import { useEffect, useState, type FormEvent } from "react";
import { useQuery } from "@powersync/react";
import type { TskFolder, TskTask } from "../lib/schema";
import {
  createTask,
  buildDueIso,
  isoToLocalParts,
  parseLinks,
  parsePlaces,
  updateTask,
  type Place,
  type Priority,
  type Recurrence,
} from "../lib/tasks";
import { mapsUrl, parseCoords } from "../lib/files-utils";
import { FOLDER_ICONS, IcoCheck } from "./icons";
import Attachments from "./Attachments";
import DateField from "./DateField";
import { IcoLink, IcoPin } from "./icons";

type Row = TskTask & { id: string };

// Tarefa nova: o painel é recriado após salvar; esta marca faz o aviso "salva" aparecer mesmo assim.
let showSavedOnMount = false;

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
  isEvent?: boolean;
  folderId: string | null;
}

interface Props {
  taskId: string | null; // null = tarefa nova (ainda não gravada)
  draft: NewDraft | null;
  onClose: () => void;
  onSaved: (id: string) => void; // tarefa nova gravada: o painel passa a editá-la
  onDirtyChange: (dirty: boolean) => void;
}

// Área à direita (tela cheia em telas pequenas): visualiza e edita uma tarefa.
export default function TaskPanel({
  taskId,
  draft,
  onClose,
  onSaved,
  onDirtyChange,
}: Props) {
  const { data } = useQuery<Row>(
    `SELECT * FROM tsk_tasks WHERE id = ? AND deleted_at IS NULL`,
    [taskId ?? ""],
  );
  // Ao trocar de tarefa, a consulta ainda pode devolver por um instante a linha da tarefa anterior:
  // só vale a linha cujo id é o da tarefa pedida (senão o painel abria com o conteúdo antigo).
  const task = taskId && data[0]?.id === taskId ? data[0] : undefined;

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
      onSaved={onSaved}
      onDirtyChange={onDirtyChange}
    />
  );
}

interface FormProps {
  task: Row | null;
  draft: NewDraft | null;
  onClose: () => void;
  onSaved: (id: string) => void;
  onDirtyChange: (dirty: boolean) => void;
}

function PanelForm({
  task,
  draft,
  onClose,
  onSaved,
  onDirtyChange,
}: FormProps) {
  const { data: folders } = useQuery<TskFolder & { id: string }>(
    `SELECT * FROM tsk_folders WHERE deleted_at IS NULL ORDER BY (coalesce(kind, 'tarefas') = 'notas'), sort_order, lower(name)`,
  );

  const parts = isoToLocalParts(task?.due_at ?? null, task?.due_has_time ?? 0);
  const [title, setTitle] = useState(task?.title ?? draft?.title ?? "");
  const [description, setDescription] = useState(task?.description ?? "");
  const [folderId, setFolderId] = useState<string>(
    task ? (task.folder_id ?? "") : (draft?.folderId ?? ""),
  );
  const [isEvent, setIsEvent] = useState<boolean>(
    task ? !!task.is_event : !!draft?.isEvent,
  );
  const [isNote, setIsNote] = useState<boolean>(
    task ? !!task.is_note : !!draft?.isNote,
  );
  const [icon, setIcon] = useState<string | null>(task?.icon ?? null);
  const [priority, setPriority] = useState<Priority>(
    (task?.priority as Priority) ?? "normal",
  );
  const [hasTime, setHasTime] = useState(!!task?.due_has_time);
  const [dueDate, setDueDate] = useState(parts.date);
  const [dueTime, setDueTime] = useState(parts.time);
  const [recurrence, setRecurrence] = useState<Recurrence | "">(
    (task?.recurrence as Recurrence | null) ?? "",
  );
  const [links, setLinks] = useState<string[]>(parseLinks(task?.link));
  const [newLink, setNewLink] = useState("");
  const [places, setPlaces] = useState<Place[]>(task ? parsePlaces(task) : []);
  const [coordsText, setCoordsText] = useState("");
  const [locLabel, setLocLabel] = useState("");
  const [locMsg, setLocMsg] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [savedMsg, setSavedMsg] = useState(showSavedOnMount);
  useEffect(() => {
    showSavedOnMount = false;
  }, []);
  useEffect(() => {
    if (!savedMsg) return;
    const t = setTimeout(() => setSavedMsg(false), 3000);
    return () => clearTimeout(t);
  }, [savedMsg]);

  // Há alterações não salvas? Compara o conteúdo atual com o último estado salvo.
  const snapshot = JSON.stringify([
    title,
    description,
    folderId,
    isNote,
    isEvent,
    icon,
    priority,
    hasTime,
    dueDate,
    dueTime,
    recurrence,
    links,
    newLink,
    places,
  ]);
  const [baseline, setBaseline] = useState(snapshot);
  const dirty = snapshot !== baseline;
  useEffect(() => {
    onDirtyChange(dirty);
  }, [dirty, onDirtyChange]);
  useEffect(() => () => onDirtyChange(false), [onDirtyChange]);

  function close() {
    if (dirty && !confirm("Há alterações não salvas. Descartar as mudanças?"))
      return;
    onClose();
  }

  function addLink() {
    const v = newLink.trim();
    if (!v) return;
    if (!links.includes(v)) setLinks([...links, v]);
    setNewLink("");
  }

  async function save(e: FormEvent) {
    e.preventDefault();
    if (!title.trim()) return;
    if (isEvent && !dueDate) {
      alert("Informe a data do evento.");
      return;
    }
    const dueAt =
      !isNote && dueDate
        ? buildDueIso(dueDate, hasTime ? dueTime : null)
        : null;
    // Link digitado e ainda não adicionado entra junto.
    const allLinks =
      newLink.trim() && !links.includes(newLink.trim())
        ? [...links, newLink.trim()]
        : links;
    const values = {
      title,
      description,
      folderId: folderId || null,
      priority: isEvent ? ("normal" as Priority) : priority,
      dueAt,
      dueHasTime: !isNote && !!dueDate && hasTime,
      recurrence: isNote || isEvent ? null : recurrence || null,
      link: allLinks.join("\n"),
      places,
      isNote,
      isEvent,
      icon,
    };
    setSaving(true);
    try {
      if (task) {
        await updateTask(task, values);
        setLinks(allLinks);
        setNewLink("");
        setSavedMsg(true);
        // O que acabou de ser salvo vira o novo ponto de comparação.
        setBaseline(
          JSON.stringify([
            title,
            description,
            folderId,
            isNote,
            isEvent,
            icon,
            priority,
            hasTime,
            dueDate,
            dueTime,
            recurrence,
            allLinks,
            "",
            places,
          ]),
        );
      } else {
        const id = await createTask(values);
        showSavedOnMount = true;
        onSaved(id); // passa a editar a tarefa recém-criada
      }
    } finally {
      setSaving(false);
    }
  }

  function addPlace(lat: number, lon: number) {
    setPlaces([...places, { lat, lon, label: locLabel.trim() }]);
    setLocLabel("");
    setCoordsText("");
    setLocMsg(null);
  }

  function useMyPosition() {
    setLocMsg(null);
    if (!navigator.geolocation) {
      setLocMsg("Este navegador não oferece geolocalização.");
      return;
    }
    setLocMsg("Obtendo posição…");
    navigator.geolocation.getCurrentPosition(
      (pos) =>
        addPlace(
          Number(pos.coords.latitude.toFixed(6)),
          Number(pos.coords.longitude.toFixed(6)),
        ),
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
    addPlace(c.lat, c.lon);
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
              : isEvent
                ? task
                  ? "Evento"
                  : "Novo evento"
                : task
                  ? "Tarefa"
                  : "Nova tarefa"}
          </strong>
          <div className="inline">
            {savedMsg && !dirty ? (
              <small className="saved-msg" role="status">
                {isNote
                  ? "Nota salva"
                  : isEvent
                    ? "Evento salvo"
                    : "Tarefa salva"}{" "}
                <IcoCheck />
              </small>
            ) : (
              dirty && <small className="hint">alterado</small>
            )}
            <button type="submit" className="small" disabled={saving}>
              Salvar
            </button>
            <button type="button" className="ghost small" onClick={close}>
              Fechar
            </button>
          </div>
        </div>

        <fieldset className="fields">
          <label className="title-row">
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
                value={isNote ? "nota" : isEvent ? "evento" : "tarefa"}
                onChange={(e) => {
                  setIsNote(e.target.value === "nota");
                  setIsEvent(e.target.value === "evento");
                }}
              >
                <option value="tarefa">Tarefa</option>
                <option value="nota">Nota</option>
                <option value="evento">Evento</option>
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
                    {f.name}
                  </option>
                ))}
              </select>
            </label>
            {!isNote && !isEvent && (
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
            {!isNote && !isEvent && (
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
          {isNote && (
            <details className="note-icon-pick">
              <summary>
                Ícone da nota:{" "}
                {icon && FOLDER_ICONS[icon]
                  ? FOLDER_ICONS[icon].label
                  : "padrão"}
              </summary>
              <div
                className="icon-picker"
                role="listbox"
                aria-label="Ícone da nota"
              >
                <button
                  type="button"
                  className={`ghost small ${!icon ? "on" : ""}`}
                  onClick={() => setIcon(null)}
                >
                  Padrão
                </button>
                {Object.entries(FOLDER_ICONS).map(([key, { label, Icon }]) => (
                  <button
                    key={key}
                    type="button"
                    role="option"
                    aria-selected={icon === key}
                    className={`ghost icon-btn ${icon === key ? "on" : ""}`}
                    title={label}
                    onClick={() => setIcon(key)}
                  >
                    <Icon />
                  </button>
                ))}
              </div>
            </details>
          )}
          {!isNote && (
            <div className="due-row">
              <span className="due-label">{isEvent ? "Data" : "Prazo"}</span>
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
              {!isEvent && (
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
              )}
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
          <fieldset className="location">
            <legend>Links</legend>
            {links.map((l, i) => (
              <div className="inline" key={l}>
                <a
                  href={l}
                  target="_blank"
                  rel="noreferrer noopener"
                  className="item-link"
                >
                  <IcoLink /> {l}
                </a>
                <button
                  type="button"
                  className="ghost small"
                  onClick={() => setLinks(links.filter((_, j) => j !== i))}
                >
                  Remover
                </button>
              </div>
            ))}
            <div className="inline one-row">
              <input
                type="url"
                placeholder="https://… (novo link)"
                value={newLink}
                onChange={(e) => setNewLink(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter") {
                    e.preventDefault();
                    addLink();
                  }
                }}
              />
              <button
                type="button"
                className="ghost small"
                onClick={addLink}
                disabled={!newLink.trim()}
              >
                Adicionar
              </button>
            </div>
          </fieldset>
          <fieldset className="location">
            <legend>Localizações</legend>
            {places.map((pl, i) => (
              <div className="inline" key={i}>
                <a
                  href={mapsUrl(pl.lat, pl.lon)}
                  target="_blank"
                  rel="noreferrer noopener"
                  className="item-link"
                >
                  <IcoPin /> {pl.label ? `${pl.label} · ` : ""}
                  {pl.lat.toFixed(5)}, {pl.lon.toFixed(5)}
                </a>
                <button
                  type="button"
                  className="ghost small"
                  onClick={() => setPlaces(places.filter((_, j) => j !== i))}
                >
                  Remover
                </button>
              </div>
            ))}
            <div className="inline one-row">
              <input
                placeholder="Nome do local"
                value={locLabel}
                onChange={(e) => setLocLabel(e.target.value)}
              />
              <button
                type="button"
                className="ghost small"
                onClick={useMyPosition}
              >
                <IcoPin /> Usar minha posição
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
