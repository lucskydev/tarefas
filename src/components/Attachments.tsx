import {
  useEffect,
  useRef,
  useState,
  type ChangeEvent,
  type ReactNode,
} from "react";
import { useQuery } from "@powersync/react";
import type { TskAttachment } from "../lib/schema";
import {
  addAttachment,
  getAttachmentBlob,
  onFilesChange,
  openAttachment,
  pendingFileIds,
  removeAttachment,
} from "../lib/files";
import PhotoViewer from "./PhotoViewer";
import {
  isNative,
  nativeSave,
  nativeShare,
  nativeView,
} from "../lib/native-files";
import {
  MAX_AUDIO_SECONDS,
  formatBytes,
  formatDuration,
} from "../lib/files-utils";
import {
  IcoImage,
  IcoFile,
  IcoMic,
  IcoArchive,
  IcoPaste,
  IcoClip,
  IcoX,
  IcoStop,
} from "./icons";

type Row = TskAttachment & { id: string };

const ICON: Record<string, ReactNode> = {
  foto: <IcoImage />,
  pdf: <IcoFile />,
  audio: <IcoMic />,
  arquivo: <IcoArchive />,
};
const RECORDER_TYPES = [
  "audio/webm;codecs=opus",
  "audio/webm",
  "audio/mp4",
  "audio/ogg;codecs=opus",
];

export default function Attachments({ taskId }: { taskId: string }) {
  const { data: items } = useQuery<Row>(
    `SELECT * FROM tsk_attachments WHERE task_id = ? AND deleted_at IS NULL ORDER BY created_at`,
    [taskId],
  );

  const [pending, setPending] = useState<Set<string>>(new Set());
  const [error, setError] = useState<string | null>(null);
  const [preview, setPreview] = useState<{
    id: string;
    url: string;
    kind: string;
  } | null>(null);
  const [viewer, setViewer] = useState<{ att: Row; url: string } | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  // Marca "pendente de envio" nos arquivos que ainda não subiram.
  useEffect(() => {
    let alive = true;
    const refresh = () =>
      pendingFileIds()
        .then((s) => alive && setPending(s))
        .catch(() => {});
    refresh();
    const off = onFilesChange(refresh);
    return () => {
      alive = false;
      off();
    };
  }, []);

  // Libera a URL temporária do preview ao trocar/fechar.
  useEffect(
    () => () => {
      if (preview) URL.revokeObjectURL(preview.url);
    },
    [preview],
  );

  // Adiciona imagens coladas (Ctrl+V / Cmd+V) ou vindas do botão "Colar imagem".
  async function addPasted(blobs: Blob[]) {
    setError(null);
    for (const b of blobs) {
      const d = new Date();
      const p2 = (n: number) => String(n).padStart(2, "0");
      const ext = (b.type.split("/")[1] || "png").replace("jpeg", "jpg");
      const name = `captura-${d.getFullYear()}${p2(d.getMonth() + 1)}${p2(d.getDate())}-${p2(d.getHours())}${p2(d.getMinutes())}${p2(d.getSeconds())}.${ext}`;
      try {
        await addAttachment({ taskId, blob: b, mime: b.type, fileName: name });
      } catch (err) {
        setError(err instanceof Error ? err.message : String(err));
      }
    }
  }

  useEffect(() => {
    const onPaste = (e: ClipboardEvent) => {
      const imgs = Array.from(e.clipboardData?.items ?? [])
        .filter((it) => it.kind === "file" && it.type.startsWith("image/"))
        .map((it) => it.getAsFile())
        .filter((f): f is File => !!f);
      if (imgs.length === 0) return; // texto colado em campos continua normal
      e.preventDefault();
      void addPasted(imgs);
    };
    document.addEventListener("paste", onPaste);
    return () => document.removeEventListener("paste", onPaste);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [taskId]);

  async function pasteFromButton() {
    setError(null);
    try {
      const out: Blob[] = [];
      for (const item of await navigator.clipboard.read()) {
        const type = item.types.find((t) => t.startsWith("image/"));
        if (type) out.push(await item.getType(type));
      }
      if (out.length === 0) setError("Não há imagem na área de transferência.");
      else await addPasted(out);
    } catch {
      setError(
        "Não consegui ler a área de transferência. Clique na tarefa e use Ctrl+V.",
      );
    }
  }

  async function onPick(e: ChangeEvent<HTMLInputElement>) {
    const files = Array.from(e.target.files ?? []);
    e.target.value = ""; // permite escolher o mesmo arquivo de novo
    setError(null);
    for (const f of files) {
      try {
        await addAttachment({
          taskId,
          blob: f,
          mime: f.type,
          fileName: f.name,
        });
      } catch (err) {
        setError(err instanceof Error ? err.message : String(err));
      }
    }
  }

  const mimeOf = (a: Row) =>
    a.mime_type ??
    (a.kind === "pdf"
      ? "application/pdf"
      : a.kind === "arquivo"
        ? "application/octet-stream"
        : a.kind === "foto"
          ? "image/jpeg"
          : "application/octet-stream");
  const nameOf = (a: Row) => a.file_name ?? `anexo-${a.id.slice(0, 6)}`;

  // Salvar no aparelho: Android -> pasta Downloads/Tarefas; site -> download do navegador.
  async function save(a: Row) {
    setError(null);
    setNotice(null);
    try {
      const blob = await getAttachmentBlob(a);
      if (isNative) {
        const where = await nativeSave(blob, nameOf(a), mimeOf(a));
        setNotice(
          where ? `Salvo em ${where}.` : "Arquivo enviado para salvar.",
        );
      } else {
        const url = URL.createObjectURL(blob);
        const link = document.createElement("a");
        link.href = url;
        link.download = nameOf(a);
        document.body.appendChild(link);
        link.click();
        link.remove();
        setTimeout(() => URL.revokeObjectURL(url), 60_000);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    }
  }

  async function share(a: Row) {
    try {
      await nativeShare(await getAttachmentBlob(a), nameOf(a), mimeOf(a));
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    }
  }

  async function toggle(a: Row) {
    setError(null);
    setNotice(null);
    // Foto: tela cheia com zoom. PDF no Android: abre no leitor de PDF do aparelho.
    if (a.kind === "foto" || (a.kind === "pdf" && isNative)) {
      try {
        if (a.kind === "foto")
          setViewer({ att: a, url: await openAttachment(a) });
        else await nativeView(await getAttachmentBlob(a), nameOf(a), mimeOf(a));
      } catch (err) {
        setError(err instanceof Error ? err.message : String(err));
      }
      return;
    }
    if (preview?.id === a.id) {
      setPreview(null);
      return;
    }
    try {
      const url = await openAttachment(a);
      setPreview({ id: a.id, url, kind: a.kind ?? "" });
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
          <IcoImage /> Imagem
          <input
            type="file"
            accept="image/*"
            multiple
            hidden
            onChange={onPick}
          />
        </label>
        <label className="filebtn">
          <IcoFile /> PDF
          <input
            type="file"
            accept="application/pdf"
            multiple
            hidden
            onChange={onPick}
          />
        </label>
        <label
          className="filebtn"
          title="zip, 7z, rar, tar, tar.gz, tgz, bz2, xz…"
        >
          <IcoArchive /> Compactado
          <input
            type="file"
            accept=".zip,.7z,.rar,.tar,.gz,.tgz,.bz2,.tbz2,.xz,.txz,.zst,application/zip,application/x-7z-compressed,application/gzip,application/x-tar"
            multiple
            hidden
            onChange={onPick}
          />
        </label>
        {!isNative && typeof navigator.clipboard?.read === "function" && (
          <button
            type="button"
            className="filebtn"
            onClick={pasteFromButton}
            title="Cola a imagem copiada (ou use Ctrl+V)"
          >
            <IcoPaste /> Colar imagem
          </button>
        )}
        <VoiceRecorder taskId={taskId} onError={setError} />
      </div>
      {error && <p className="error">{error}</p>}
      {notice && <p className="hint">{notice}</p>}
      {items.length === 0 && (
        <p className="hint">
          Nenhum anexo. Dica: copie uma imagem (ex.: captura de tela) e cole
          aqui com Ctrl+V.
        </p>
      )}
      <ul className="att-list">
        {items.map((a) => (
          <li key={a.id}>
            <div className="inline">
              <span>{ICON[a.kind ?? ""] ?? <IcoClip />}</span>
              <span className="att-name">{a.file_name}</span>
              <small>
                {a.kind === "audio" && a.duration_seconds
                  ? `${formatDuration(a.duration_seconds)} · `
                  : ""}
                {formatBytes(a.size_bytes)}
              </small>
              {pending.has(a.id) && (
                <small className="pending-badge">aguardando envio</small>
              )}
              {a.kind !== "arquivo" && (
                <button
                  type="button"
                  className="ghost small"
                  onClick={() => toggle(a)}
                >
                  {preview?.id === a.id ? "Fechar" : "Ver"}
                </button>
              )}
              <button
                type="button"
                className="ghost small"
                onClick={() => save(a)}
              >
                {isNative ? "Salvar" : "Baixar"}
              </button>
              <button
                type="button"
                className="icon"
                title="Remover"
                onClick={() => remove(a)}
              >
                <IcoX />
              </button>
            </div>
            {preview?.id === a.id && (
              <div className="preview">
                {a.kind === "audio" && <audio controls src={preview.url} />}
                {a.kind === "pdf" && (
                  <a
                    href={preview.url}
                    target="_blank"
                    rel="noreferrer noopener"
                  >
                    Abrir PDF em nova aba
                  </a>
                )}
              </div>
            )}
          </li>
        ))}
      </ul>
      {viewer && (
        <PhotoViewer
          url={viewer.url}
          name={nameOf(viewer.att)}
          onClose={() => {
            URL.revokeObjectURL(viewer.url);
            setViewer(null);
          }}
          onSave={() => save(viewer.att)}
          onShare={isNative ? () => share(viewer.att) : undefined}
        />
      )}
    </fieldset>
  );
}

function VoiceRecorder({
  taskId,
  onError,
}: {
  taskId: string;
  onError: (m: string | null) => void;
}) {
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
    if (
      !navigator.mediaDevices?.getUserMedia ||
      typeof MediaRecorder === "undefined"
    ) {
      onError("Este navegador não permite gravar áudio.");
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      streamRef.current = stream;
      const type = RECORDER_TYPES.find((t) => MediaRecorder.isTypeSupported(t));
      const rec = new MediaRecorder(
        stream,
        type ? { mimeType: type } : undefined,
      );
      chunks.current = [];
      rec.ondataavailable = (e) =>
        e.data.size > 0 && chunks.current.push(e.data);
      rec.onstop = async () => {
        const duration = Math.round((Date.now() - startedAt.current) / 1000);
        const mime = rec.mimeType || type || "audio/webm";
        const blob = new Blob(chunks.current, { type: mime });
        cleanup();
        setRecording(false);
        if (blob.size === 0) return;
        const stamp = new Date()
          .toLocaleString("pt-BR")
          .replace(/[/:]/g, "-")
          .replace(", ", "_");
        try {
          await addAttachment({
            taskId,
            blob,
            mime,
            fileName: `voz_${stamp}.${mime.includes("mp4") ? "m4a" : "webm"}`,
            durationSeconds: duration,
          });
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
      onError(
        "Não consegui acessar o microfone. Verifique a permissão do navegador.",
      );
    }
  }

  function stop() {
    if (recRef.current && recRef.current.state !== "inactive")
      recRef.current.stop();
  }

  return recording ? (
    <button type="button" className="rec" onClick={stop}>
      <IcoStop /> Parar ({formatDuration(seconds)})
    </button>
  ) : (
    <button type="button" className="ghost" onClick={start}>
      <IcoMic /> Gravar voz
    </button>
  );
}
