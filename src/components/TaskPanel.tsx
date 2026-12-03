import { useEffect, useState, type FormEvent } from "react";
import { useQuery } from "@powersync/react";
import type { TskFolder, TskTask } from "../lib/schema";
import {
  createTask,
  buildDueIso,
  isoToLocalParts,
  updateTask,
  type Priority,
  type Recurrence,
} from "../lib/tasks";
import { mapsUrl, parseCoords } from "../lib/files-utils";
import Attachments from "./Attachments";
import DateField from "./DateField";

type Row = TskTask & { id: string };

// Data local (AAAA-MM-DD) de hoje + n dias, no formato do <input type="date">.
function dayStr(offset: number): string {
  const d = new Date();
  d.setDate(d.getDate() + offset);
  const p = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}

export interface NewDraft {
  title: string;
  isNote?: boolean;
  folderId: string | null;
}

interface Props {
  taskId: string | null; // null = tarefa nova (ainda não gravada)
  draft: NewDraft | null;
  onClose: () => void;
  onDirtyChange: (dirty: boolean) => void;
}

// Área à direita (tela cheia em telas pequenas): visualiza e edita uma tarefa.
export default function TaskPanel({
  taskId,
  draft,
  onClose,
  onDirtyChange,
}: Props) {
  const { data } = useQuery<Row>(
    `SELECT * FROM tsk_tasks WHERE id = ? AND deleted_at IS NULL`,
    [taskId ?? ""],
  );
  const task = taskId ? data[0] : undefined;

  if (taskId && !task) {
    return (
      <aside className="panel card">
        <div className="panel-head">
          <strong>Tarefa</strong>
          <button className="ghost small" onClick={onClose}>
            Fechar
          </button>
        </div>
        <p className="hint">Carregando…</p>
      </aside>
    );
  }

  // O formulário só recomeça ao trocar de tarefa: atualizações vindas da sincronização
  // não apagam o que está sendo digitado.
  return (
    <PanelForm
      key={taskId ?? "new"}
      task={task ?? null}
      draft={draft}
      onClose={onClose}
      onDirtyChange={onDirtyChange}
    />
  );
}

interface FormProps {
  task: Row | null;
  draft: NewDraft | null;
  onClose: () => void;
  onDirtyChange: (dirty: boolean) => void;
}

function PanelForm({ task, draft, onClose, onDirtyChange }: FormProps) {
  const { data: folders } = useQuery<TskFolder & { id: string }>(
    `SELECT * FROM tsk_folders WHERE deleted_at IS NULL ORDER BY (coalesce(kind, 'tarefas') = 'notas'), sort_order, lower(name)`,
  );

  const parts = isoToLocalParts(task?.due_at ?? null, task?.due_has_time ?? 0);
  const [title, setTitle] = useState(task?.title ?? draft?.title ?? "");
  const [description, setDescription] = useState(task?.description ?? "");
  const [folderId, setFolderId] = useState<string>(
    task ? (task.folder_id ?? "") : (draft?.folderId ?? ""),
  );
  const [isNote, setIsNote] = useState<boolean>(
    task ? !!task.is_note : !!draft?.isNote,
  );
  const [priority, setPriority] = useState<Priority>(
    (task?.priority as Priority) ?? "normal",
  );
  const [hasTime, setHasTime] = useState(!!task?.due_has_time);
  const [dueDate, setDueDate] = useState(parts.date);
  const [dueTime, setDueTime] = useState(parts.time);
  const [recurrence, setRecurrence] = useState<Recurrence | "">(
    (task?.recurrence as Recurrence | null) ?? "",
  );
  const [link, setLink] = useState(task?.link ?? "");
  const [coords, setCoords] = useState<{ lat: number; lon: number } | null>(
    task && task.latitude !== null && task.longitude !== null
      ? { lat: task.latitude, lon: task.longitude }
      : null,
  );
  const [coordsText, setCoordsText] = useState("");
  const [locLabel, setLocLabel] = useState(task?.location_label ?? "");
  const [locMsg, setLocMsg] = useState<string | null>(null);

  // Há alterações não salvas? Compara o conteúdo atual com o último estado salvo.
  const snapshot = JSON.stringify([
    title,
    description,
    folderId,
    isNote,
    priority,
    hasTime,
    dueDate,
    dueTime,
    recurrence,
    link,
    coords,
    locLabel,
  ]);
  const [baseline] = useState(snapshot);
  const dirty = snapshot !== baseline;
  useEffect(() => {
    onDirtyChange(dirty);
  }, [dirty, onDirtyChange]);
  useEffect(() => () => onDirtyChange(false), [onDirtyChange]);

  function cancel() {
    if (dirty && !confirm("Há alterações não salvas. Descartar?")) return;
    onClose();
  }

  async function save(e: FormEvent) {
    e.preventDefault();
    if (!title.trim()) return;
    const dueAt =
      !isNote && dueDate
        ? buildDueIso(dueDate, hasTime ? dueTime : null)
        : null;
    const values = {
      title,
      description,
      folderId: folderId || null,
      priority,
      dueAt,
      dueHasTime: !isNote && !!dueDate && hasTime,
      recurrence: isNote ? null : recurrence || null,
      link,
      latitude: coords?.lat ?? null,
      longitude: coords?.lon ?? null,
      locationLabel: locLabel,
      isNote,
    };
    if (task) {
      await updateTask(task, values);
    } else {
      await createTask(values);
    }
    onClose(); // salvar fecha o painel
  }

  function useMyPosition() {
    setLocMsg(null);
    if (!navigator.geolocation) {
      setLocMsg("Este navegador não oferece geolocalização.");
      return;
    }
    setLocMsg("Obtendo posição…");
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        setCoords({
          lat: Number(pos.coords.latitude.toFixed(6)),
          lon: Number(pos.coords.longitude.toFixed(6)),
        });
        setLocMsg(null);
      },
      (err) =>
        setLocMsg(
          err.code === err.PERMISSION_DENIED
            ? "Permissão de localização negada."
            : "Não foi possível obter a posição.",
        ),
      { enableHighAccuracy: true, timeout: 15000 },
    );
  }

  function applyCoordsText() {
    const c = parseCoords(coordsText);
    if (!c) {
      setLocMsg("Coordenadas inválidas. Exemplo: -23.5505, -46.6333");
      return;
    }
    setCoords(c);
    setCoordsText("");
    setLocMsg(null);
  }

  return (
    <aside className="panel card">
      <form onSubmit={save}>
        <div className="panel-head">
          <strong>
            {isNote
              ? task
                ? "Nota"
                : "Nova nota"
              : task
                ? "Tarefa"
                : "Nova tarefa"}
          </strong>
          <div className="inline">
            <button type="submit" className="small">
              Salvar
            </button>
            <button type="button" className="ghost small" onClick={cancel}>
              Cancelar
            </button>
          </div>
        </div>

        <fieldset className="fields">
          <label>
            Título
            <input
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              required
              autoFocus
            />
          </label>
          <div className="grid-meta">
            <label>
              Tipo
              <select
                value={isNote ? "nota" : "tarefa"}
                onChange={(e) => setIsNote(e.target.value === "nota")}
              >
                <option value="tarefa">Tarefa</option>
                <option value="nota">Nota</option>
              </select>
            </label>
            <label>
              Pasta
              <select
                value={folderId}
                onChange={(e) => setFolderId(e.target.value)}
              >
                <option value="">Sem pasta</option>
                {folders.map((f) => (
                  <option key={f.id} value={f.id}>
                    {f.kind === "notas" ? "🗒️" : "☑️"} {f.name}
                  </option>
                ))}
              </select>
            </label>
            {!isNote && (
              <label>
                Prioridade
                <select
                  value={priority}
                  onChange={(e) => setPriority(e.target.value as Priority)}
                >
                  <option value="alta">alta</option>
                  <option value="normal">normal</option>
                  <option value="baixa">baixa</option>
                </select>
              </label>
            )}
            {!isNote && (
              <label>
                Recorrência
                <select
                  value={recurrence}
                  onChange={(e) =>
                    setRecurrence(e.target.value as Recurrence | "")
                  }
                >
                  <option value="">não repete</option>
                  <option value="mensal">mensal</option>
                  <option value="semestral">semestral</option>
                  <option value="anual">anual</option>
                </select>
              </label>
            )}
          </div>
          {!isNote && (
            <div className="due-row">
              <span className="due-label">Prazo</span>
              <button
                type="button"
                className={`ghost small ${dueDate === dayStr(0) ? "on" : ""}`}
                onClick={() => setDueDate(dayStr(0))}
              >
                Hoje
              </button>
              <button
                type="button"
                className={`ghost small ${dueDate === dayStr(1) ? "on" : ""}`}
                onClick={() => setDueDate(dayStr(1))}
              >
                Amanhã
              </button>
              <button
                type="button"
                className={`ghost small ${!dueDate ? "on" : ""}`}
                onClick={() => {
                  setDueDate("");
                  setHasTime(false);
                }}
              >
                Sem prazo
              </button>
              <DateField value={dueDate} onChange={setDueDate} />
              {dueDate && (
                <label className="toggle">
                  <input
                    type="checkbox"
                    checked={hasTime}
                    onChange={(e) => setHasTime(e.target.checked)}
                  />{" "}
                  Hora
                </label>
              )}
              {dueDate && hasTime && (
                <input
                  type="time"
                  value={dueTime}
                  onChange={(e) => setDueTime(e.target.value)}
                />
              )}
            </div>
          )}
          <label className="desc-label">
            Descrição
            <textarea
              className="desc-area"
              value={description}
              onChange={(e) => setDescription(e.target.value)}
            />
          </label>
          <div className="link-row">
            <label>
              Link
              <input
                type="url"
                placeholder="https://…"
                value={link}
                onChange={(e) => setLink(e.target.value)}
              />
            </label>
            {link && (
              <a
                href={link}
                target="_blank"
                rel="noreferrer noopener"
                title="Abrir link"
              >
                🔗 Abrir
              </a>
            )}
          </div>
          <fieldset className="location">
            <legend>Localização</legend>
            {coords ? (
              <div className="inline">
                <a
                  href={mapsUrl(coords.lat, coords.lon)}
                  target="_blank"
                  rel="noreferrer noopener"
                >
                  📍 {locLabel ? `${locLabel} · ` : ""}
                  {coords.lat.toFixed(5)}, {coords.lon.toFixed(5)}
                </a>
                <button
                  type="button"
                  className="ghost small"
                  onClick={() => setCoords(null)}
                >
                  Remover
                </button>
              </div>
            ) : (
              <p className="hint">Sem localização.</p>
            )}
            {
              <>
                <input
                  placeholder="Nome do local (opcional)"
                  value={locLabel}
                  onChange={(e) => setLocLabel(e.target.value)}
                />
                <div className="inline">
                  <button
                    type="button"
                    className="ghost"
                    onClick={useMyPosition}
                  >
                    📍 Usar minha posição
                  </button>
                  <input
                    placeholder="ou cole: -23.5505, -46.6333"
                    value={coordsText}
                    onChange={(e) => setCoordsText(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === "Enter") {
                        e.preventDefault();
                        applyCoordsText();
                      }
                    }}
                  />
                  <button
                    type="button"
                    className="ghost small"
                    onClick={applyCoordsText}
                    disabled={!coordsText.trim()}
                  >
                    Aplicar
                  </button>
                </div>
                {locMsg && <p className="hint">{locMsg}</p>}
              </>
            }
          </fieldset>
        </fieldset>

        {task ? (
          <Attachments taskId={task.id} />
        ) : (
          <p className="hint">
            Salve a tarefa para poder anexar fotos, PDFs e recados de voz.
          </p>
        )}
      </form>
    </aside>
  );
}
