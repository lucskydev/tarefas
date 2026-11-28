import { useState, type FormEvent } from 'react';
import { useQuery } from '@powersync/react';
import type { TskFolder, TskTask } from '../lib/schema';
import { isoToLocalParts, updateTask, type Priority, type Recurrence } from '../lib/tasks';
import { mapsUrl, parseCoords } from '../lib/files-utils';
import Attachments from './Attachments';

interface Props {
  task: TskTask & { id: string };
  onClose: () => void;
}

export default function EditTask({ task, onClose }: Props) {
  const { data: folders } = useQuery<TskFolder & { id: string }>(
    `SELECT * FROM tsk_folders WHERE deleted_at IS NULL ORDER BY sort_order, lower(name)`
  );

  const parts = isoToLocalParts(task.due_at);
  const [title, setTitle] = useState(task.title ?? '');
  const [description, setDescription] = useState(task.description ?? '');
  const [folderId, setFolderId] = useState<string>(task.folder_id ?? '');
  const [priority, setPriority] = useState<Priority>((task.priority as Priority) ?? 'normal');
  const [hasDue, setHasDue] = useState(!!task.due_at);
  const [hasTime, setHasTime] = useState(!!task.due_has_time);
  const [dueDate, setDueDate] = useState(parts.date);
  const [dueTime, setDueTime] = useState(parts.time);
  const [recurrence, setRecurrence] = useState<Recurrence | ''>((task.recurrence as Recurrence | null) ?? '');
  const [link, setLink] = useState(task.link ?? '');
  const [coords, setCoords] = useState<{ lat: number; lon: number } | null>(
    task.latitude !== null && task.longitude !== null ? { lat: task.latitude, lon: task.longitude } : null
  );
  const [coordsText, setCoordsText] = useState('');
  const [locLabel, setLocLabel] = useState(task.location_label ?? '');
  const [locMsg, setLocMsg] = useState<string | null>(null);

  async function save(e: FormEvent) {
    e.preventDefault();
    if (!title.trim()) return;
    const dueAt = hasDue && dueDate ? new Date(`${dueDate}T${hasTime ? dueTime : '00:00'}`).toISOString() : null;
    await updateTask(task, {
      title,
      description,
      folderId: folderId || null,
      priority,
      dueAt,
      dueHasTime: hasDue && hasTime,
      recurrence: recurrence || null,
      link,
      latitude: coords?.lat ?? null,
      longitude: coords?.lon ?? null,
      locationLabel: locLabel,
    });
    onClose();
  }

  function useMyPosition() {
    setLocMsg(null);
    if (!navigator.geolocation) {
      setLocMsg('Este navegador não oferece geolocalização.');
      return;
    }
    setLocMsg('Obtendo posição…');
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        setCoords({ lat: Number(pos.coords.latitude.toFixed(6)), lon: Number(pos.coords.longitude.toFixed(6)) });
        setLocMsg(null);
      },
      (err) => setLocMsg(err.code === err.PERMISSION_DENIED ? 'Permissão de localização negada.' : 'Não foi possível obter a posição.'),
      { enableHighAccuracy: true, timeout: 15000 }
    );
  }

  function applyCoordsText() {
    const c = parseCoords(coordsText);
    if (!c) {
      setLocMsg('Coordenadas inválidas. Exemplo: -23.5505, -46.6333');
      return;
    }
    setCoords(c);
    setCoordsText('');
    setLocMsg(null);
  }

  return (
    <div className="overlay" onClick={onClose}>
      <form className="card modal" onSubmit={save} onClick={(e) => e.stopPropagation()}>
        <h2>Editar tarefa</h2>
        <label>
          Título
          <input value={title} onChange={(e) => setTitle(e.target.value)} required autoFocus />
        </label>
        <label>
          Descrição
          <textarea value={description} onChange={(e) => setDescription(e.target.value)} />
        </label>
        <div className="inline">
          <label>
            Pasta
            <select value={folderId} onChange={(e) => setFolderId(e.target.value)}>
              <option value="">Sem pasta</option>
              {folders.map((f) => (
                <option key={f.id} value={f.id}>
                  {f.name}
                </option>
              ))}
            </select>
          </label>
          <label>
            Prioridade
            <select value={priority} onChange={(e) => setPriority(e.target.value as Priority)}>
              <option value="alta">alta</option>
              <option value="normal">normal</option>
              <option value="baixa">baixa</option>
            </select>
          </label>
          <label>
            Recorrência
            <select value={recurrence} onChange={(e) => setRecurrence(e.target.value as Recurrence | '')}>
              <option value="">não repete</option>
              <option value="mensal">mensal</option>
              <option value="semestral">semestral</option>
              <option value="anual">anual</option>
            </select>
          </label>
        </div>
        <label className="toggle">
          <input type="checkbox" checked={hasDue} onChange={(e) => setHasDue(e.target.checked)} /> Definir prazo
        </label>
        {hasDue && (
          <div className="inline">
            <input type="date" value={dueDate} onChange={(e) => setDueDate(e.target.value)} required />
            <label className="toggle">
              <input type="checkbox" checked={hasTime} onChange={(e) => setHasTime(e.target.checked)} /> Com hora
            </label>
            {hasTime && <input type="time" value={dueTime} onChange={(e) => setDueTime(e.target.value)} />}
          </div>
        )}
        <label>
          Link
          <input type="url" placeholder="https://…" value={link} onChange={(e) => setLink(e.target.value)} />
        </label>
        <fieldset className="location">
          <legend>Localização</legend>
          {coords ? (
            <div className="inline">
              <a href={mapsUrl(coords.lat, coords.lon)} target="_blank" rel="noreferrer noopener">
                📍 {coords.lat.toFixed(5)}, {coords.lon.toFixed(5)}
              </a>
              <button type="button" className="ghost small" onClick={() => setCoords(null)}>
                Remover
              </button>
            </div>
          ) : (
            <p className="hint">Sem localização.</p>
          )}
          <input placeholder="Nome do local (opcional)" value={locLabel} onChange={(e) => setLocLabel(e.target.value)} />
          <div className="inline">
            <button type="button" className="ghost" onClick={useMyPosition}>
              📍 Usar minha posição
            </button>
            <input
              placeholder="ou cole: -23.5505, -46.6333"
              value={coordsText}
              onChange={(e) => setCoordsText(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  e.preventDefault();
                  applyCoordsText();
                }
              }}
            />
            <button type="button" className="ghost small" onClick={applyCoordsText} disabled={!coordsText.trim()}>
              Aplicar
            </button>
          </div>
          {locMsg && <p className="hint">{locMsg}</p>}
        </fieldset>
        <Attachments taskId={task.id} />
        <div className="inline actions">
          <button type="button" className="ghost" onClick={onClose}>
            Cancelar
          </button>
          <button>Salvar</button>
        </div>
      </form>
    </div>
  );
}
