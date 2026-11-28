import { useEffect, useRef, useState, type ChangeEvent } from 'react';
import { useQuery } from '@powersync/react';
import type { TskAttachment } from '../lib/schema';
import { addAttachment, onFilesChange, openAttachment, pendingFileIds, removeAttachment } from '../lib/files';
import { MAX_AUDIO_SECONDS, formatBytes, formatDuration } from '../lib/files-utils';

type Row = TskAttachment & { id: string };

const ICON: Record<string, string> = { foto: '🖼️', pdf: '📄', audio: '🎙️' };
const RECORDER_TYPES = ['audio/webm;codecs=opus', 'audio/webm', 'audio/mp4', 'audio/ogg;codecs=opus'];

export default function Attachments({ taskId }: { taskId: string }) {
  const { data: items } = useQuery<Row>(
    `SELECT * FROM tsk_attachments WHERE task_id = ? AND deleted_at IS NULL ORDER BY created_at`,
    [taskId]
  );

  const [pending, setPending] = useState<Set<string>>(new Set());
  const [error, setError] = useState<string | null>(null);
  const [preview, setPreview] = useState<{ id: string; url: string; kind: string } | null>(null);

  // Marca "pendente de envio" nos arquivos que ainda não subiram.
  useEffect(() => {
    let alive = true;
    const refresh = () => pendingFileIds().then((s) => alive && setPending(s)).catch(() => {});
    refresh();
    const off = onFilesChange(refresh);
    return () => {
      alive = false;
      off();
    };
  }, []);

  // Libera a URL temporária do preview ao trocar/fechar.
  useEffect(() => () => { if (preview) URL.revokeObjectURL(preview.url); }, [preview]);

  async function onPick(e: ChangeEvent<HTMLInputElement>) {
    const files = Array.from(e.target.files ?? []);
    e.target.value = ''; // permite escolher o mesmo arquivo de novo
    setError(null);
    for (const f of files) {
      try {
        await addAttachment({ taskId, blob: f, mime: f.type, fileName: f.name });
      } catch (err) {
        setError(err instanceof Error ? err.message : String(err));
      }
    }
  }

  async function toggle(a: Row) {
    setError(null);
    if (preview?.id === a.id) {
      setPreview(null);
      return;
    }
    try {
      const url = await openAttachment(a);
      setPreview({ id: a.id, url, kind: a.kind ?? '' });
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    }
  }

  async function remove(a: Row) {
    if (!confirm(`Remover o anexo "${a.file_name}"?`)) return;
    if (preview?.id === a.id) setPreview(null);
    await removeAttachment(a);
  }

  return (
    <fieldset className="attachments">
      <legend>Anexos</legend>
      <div className="inline">
        <label className="filebtn">
          🖼️ Foto
          <input type="file" accept="image/*" multiple hidden onChange={onPick} />
        </label>
        <label className="filebtn">
          📄 PDF
          <input type="file" accept="application/pdf" multiple hidden onChange={onPick} />
        </label>
        <VoiceRecorder taskId={taskId} onError={setError} />
      </div>
      {error && <p className="error">{error}</p>}
      {items.length === 0 && <p className="hint">Nenhum anexo.</p>}
      <ul className="att-list">
        {items.map((a) => (
          <li key={a.id}>
            <div className="inline">
              <span>{ICON[a.kind ?? ''] ?? '📎'}</span>
              <span className="att-name">{a.file_name}</span>
              <small>
                {a.kind === 'audio' && a.duration_seconds ? `${formatDuration(a.duration_seconds)} · ` : ''}
                {formatBytes(a.size_bytes)}
              </small>
              {pending.has(a.id) && <small className="pending-badge">aguardando envio</small>}
              <button type="button" className="ghost small" onClick={() => toggle(a)}>
                {preview?.id === a.id ? 'Fechar' : 'Ver'}
              </button>
              <button type="button" className="icon" title="Remover" onClick={() => remove(a)}>
                ×
              </button>
            </div>
            {preview?.id === a.id && (
              <div className="preview">
                {a.kind === 'foto' && <img src={preview.url} alt={a.file_name ?? 'foto'} />}
                {a.kind === 'audio' && <audio controls src={preview.url} />}
                {a.kind === 'pdf' && (
                  <a href={preview.url} target="_blank" rel="noreferrer noopener">
                    Abrir PDF em nova aba
                  </a>
                )}
              </div>
            )}
          </li>
        ))}
      </ul>
    </fieldset>
  );
}

function VoiceRecorder({ taskId, onError }: { taskId: string; onError: (m: string | null) => void }) {
  const [recording, setRecording] = useState(false);
  const [seconds, setSeconds] = useState(0);
  const recRef = useRef<MediaRecorder | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const timerRef = useRef<number | null>(null);
  const chunks = useRef<Blob[]>([]);
  const startedAt = useRef(0);

  function cleanup() {
    if (timerRef.current) window.clearInterval(timerRef.current);
    timerRef.current = null;
    streamRef.current?.getTracks().forEach((t) => t.stop());
    streamRef.current = null;
  }
  useEffect(() => cleanup, []);

  async function start() {
    onError(null);
    if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === 'undefined') {
      onError('Este navegador não permite gravar áudio.');
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      streamRef.current = stream;
      const type = RECORDER_TYPES.find((t) => MediaRecorder.isTypeSupported(t));
      const rec = new MediaRecorder(stream, type ? { mimeType: type } : undefined);
      chunks.current = [];
      rec.ondataavailable = (e) => e.data.size > 0 && chunks.current.push(e.data);
      rec.onstop = async () => {
        const duration = Math.round((Date.now() - startedAt.current) / 1000);
        const mime = rec.mimeType || type || 'audio/webm';
        const blob = new Blob(chunks.current, { type: mime });
        cleanup();
        setRecording(false);
        if (blob.size === 0) return;
        const stamp = new Date().toLocaleString('pt-BR').replace(/[/:]/g, '-').replace(', ', '_');
        try {
          await addAttachment({ taskId, blob, mime, fileName: `voz_${stamp}.${mime.includes('mp4') ? 'm4a' : 'webm'}`, durationSeconds: duration });
        } catch (err) {
          onError(err instanceof Error ? err.message : String(err));
        }
      };
      recRef.current = rec;
      startedAt.current = Date.now();
      setSeconds(0);
      rec.start();
      setRecording(true);
      timerRef.current = window.setInterval(() => {
        const s = Math.round((Date.now() - startedAt.current) / 1000);
        setSeconds(s);
        if (s >= MAX_AUDIO_SECONDS) stop();
      }, 500);
    } catch {
      cleanup();
      onError('Não consegui acessar o microfone. Verifique a permissão do navegador.');
    }
  }

  function stop() {
    if (recRef.current && recRef.current.state !== 'inactive') recRef.current.stop();
  }

  return recording ? (
    <button type="button" className="rec" onClick={stop}>
      ⏹ Parar ({formatDuration(seconds)})
    </button>
  ) : (
    <button type="button" className="ghost" onClick={start}>
      🎙️ Gravar voz
    </button>
  );
}
