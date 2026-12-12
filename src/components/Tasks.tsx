import { useQuery } from "@powersync/react";
import type { TskTask } from "../lib/schema";
import { parseLinks, parsePlaces } from "../lib/tasks";
import { mapsUrl } from "../lib/files-utils";
import { plainFirstLine } from "../lib/markdown";
import { dueInfo, dueParts, localDateStr } from "../lib/due";
import { isFolderId, type FolderSelection } from "./Folders";
import {
  completeTask,
  deleteTask,
  reopenTask,
  setPriority,
  type Priority,
} from "../lib/tasks";
import {
  IcoNote,
  IcoRepeat,
  IcoLink,
  IcoPin,
  IcoClip,
  IcoClock,
  IcoCheck,
  IcoX,
  FOLDER_ICONS,
  IcoEvent,
} from "./icons";

// Sem maiúsculas e sem acentos, para "acao" achar "Ação".
const norm = (x: string) =>
  x
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase();

type Row = TskTask & { id: string; att_count: number };

const PRIORITIES: Priority[] = ["alta", "normal", "baixa"];

const due = (t: Row) => dueInfo(t.due_at, t.due_has_time, !!t.completed_at);

interface Props {
  folder: FolderSelection;
  selectedId: string | null;
  onOpen: (id: string) => void;
  onDeleted: (id: string) => void;
  search: string;
}

export default function Tasks({
  folder,
  selectedId,
  onOpen,
  onDeleted,
  search,
}: Props) {
  const { data: kindRows } = useQuery<{ kind: string | null }>(
    "SELECT kind FROM tsk_folders WHERE id = ?",
    [isFolderId(folder) ? folder : ""],
  );
  const folderKind = kindRows[0]?.kind ?? null;
  const where: string[] = ["t.deleted_at IS NULL"];
  const params: unknown[] = [];
  let order = `(t.completed_at IS NOT NULL),
               CASE t.priority WHEN 'alta' THEN 0 WHEN 'normal' THEN 1 ELSE 2 END,
               (t.due_at IS NULL), t.due_at, t.created_at`;

  // Notas só aparecem no item "Notas" e dentro das pastas; eventos em Próximas, Todas, Eventos e nas pastas.
  const NOTE = "coalesce(t.is_note, 0) = 1";
  const EVENT = "coalesce(t.is_event, 0) = 1";
  const TASK = "coalesce(t.is_note, 0) = 0 AND coalesce(t.is_event, 0) = 0";
  const today = localDateStr(0);
  const dayStart = new Date();
  dayStart.setHours(0, 0, 0, 0);
  // Evento a partir de hoje (sem hora: data de calendário; com hora: instante).
  const EVENT_FROM_TODAY = `(${EVENT} AND t.due_at IS NOT NULL AND ((coalesce(t.due_has_time, 0) = 0 AND date(t.due_at) >= ?) OR (t.due_has_time = 1 AND t.due_at >= ?)))`;
  if (folder === "notes") {
    where.push(NOTE);
    order = "lower(t.title), t.title";
  } else if (folder === "events") {
    where.push(EVENT, "t.completed_at IS NULL");
    order = "(t.due_at IS NULL), t.due_at, t.created_at";
  } else if (folder === "done") {
    where.push("t.completed_at IS NOT NULL", `(${TASK} OR ${EVENT})`);
    order = "t.completed_at DESC";
  } else {
    where.push("t.completed_at IS NULL");
    if (folder === "none") {
      where.push(TASK, "t.folder_id IS NULL");
    } else if (isFolderId(folder)) {
      where.push("t.folder_id = ?");
      params.push(folder);
      // Pasta de notas: ordem alfabética pelo título.
      if (folderKind === "notas") order = "lower(t.title), t.title";
    } else if (folder === "all") {
      where.push(`((${TASK}) OR ${EVENT_FROM_TODAY})`);
      params.push(today, dayStart.toISOString());
      order = `(t.due_at IS NULL), t.due_at,
               CASE t.priority WHEN 'alta' THEN 0 WHEN 'normal' THEN 1 ELSE 2 END, t.created_at`;
    } else if (folder === "next") {
      // Tarefas: todas as vencidas, hoje e os próximos 2 dias (por data); depois as sem data. Eventos: hoje e amanhã.
      // Sem hora: compara a data de calendário (UTC). Com hora: compara o instante com o início de depois de amanhã.
      const end = new Date();
      end.setHours(0, 0, 0, 0);
      end.setDate(end.getDate() + 3);
      where.push(
        `((${TASK} AND (t.due_at IS NULL OR (coalesce(t.due_has_time, 0) = 0 AND date(t.due_at) <= ?) OR (t.due_has_time = 1 AND t.due_at < ?)))
          OR (${EVENT_FROM_TODAY} AND ((coalesce(t.due_has_time, 0) = 0 AND date(t.due_at) <= ?) OR (t.due_has_time = 1 AND t.due_at < ?))))`,
      );
      const endIso = end.toISOString();
      params.push(
        localDateStr(2),
        endIso,
        today,
        dayStart.toISOString(),
        localDateStr(2),
        endIso,
      );
      order = `(t.due_at IS NULL), t.due_at,
               CASE t.priority WHEN 'alta' THEN 0 WHEN 'normal' THEN 1 ELSE 2 END, t.created_at`;
    }
  }

  // Pesquisa: ignora pasta/tipo/situação e procura em tarefas e notas (título e descrição).
  const query = norm(search.trim());
  const searching = query !== "";
  if (searching) {
    where.length = 1;
    params.length = 0;
    order = "(t.completed_at IS NOT NULL), t.updated_at DESC";
  }

  const { data: allRows } = useQuery<Row>(
    `SELECT t.*,
            (SELECT count(*) FROM tsk_attachments a WHERE a.task_id = t.id AND a.deleted_at IS NULL) AS att_count
       FROM tsk_tasks t
      WHERE ${where.join(" AND ")}
      ORDER BY ${order}`,
    params,
  );

  const filtered = searching
    ? allRows.filter(
        (t) =>
          norm(t.title ?? "").includes(query) ||
          norm(t.description ?? "").includes(query),
      )
    : allRows;

  // Eventos vêm antes das tarefas: em "Próximas", dentro de cada dia; em "Todas", no topo.
  const dayKey = (t: Row) => {
    if (!t.due_at) return Number.MAX_SAFE_INTEGER;
    const p = dueParts(t.due_at, t.due_has_time);
    return p.y * 10000 + p.m * 100 + p.d;
  };
  const tasks =
    searching || (folder !== "next" && folder !== "all")
      ? filtered
      : [...filtered].sort(
          (a, b) =>
            dayKey(a) - dayKey(b) ||
            (b.is_event ? 1 : 0) - (a.is_event ? 1 : 0),
        );

  // Onde fica a separação entre blocos: em "Próximas", entre atrasadas | hoje | amanhã | dias seguintes | sem data;
  // em "Todas", entre dias diferentes (itens do mesmo dia formam um bloco).
  const groupOf = (t: Row): string => {
    const d = due(t);
    if (folder === "all") return d ? String(dayKey(t)) : "sem-data";
    return !d
      ? "sem-data"
      : d.diff < 0
        ? "atrasadas"
        : d.diff === 0
          ? "hoje"
          : d.diff === 1
            ? "amanha"
            : "depois";
  };
  const startsBlock = (i: number) =>
    (folder === "next" || folder === "all") &&
    !searching &&
    i > 0 &&
    groupOf(tasks[i - 1]) !== groupOf(tasks[i]);

  const itemIcons = (t: Row) => (
    <span className="icons">
      {t.link && (
        <span title="Tem link">
          <IcoLink />
        </span>
      )}
      {t.latitude !== null && t.longitude !== null && (
        <span title="Tem localização">
          <IcoPin />
        </span>
      )}
      {t.att_count > 0 && (
        <span title={`${t.att_count} anexo(s)`}>
          <IcoClip />
          {t.att_count > 1 ? t.att_count : ""}
        </span>
      )}
    </span>
  );

  async function remove(t: Row) {
    if (
      !confirm(
        "Mandar para a lixeira? Os anexos vão junto e podem ser restaurados.",
      )
    )
      return;
    await deleteTask(t.id);
    onDeleted(t.id);
  }

  return (
    <section className="tasks">
      {searching && (
        <p className="hint">
          Resultados para “{search.trim()}”: {tasks.length}
        </p>
      )}
      {tasks.length === 0 && (
        <p className="empty">
          {searching ? "Nada encontrado." : "Nenhuma tarefa aqui."}
        </p>
      )}
      <ul>
        {tasks.map((t, i) =>
          t.is_event ? (
            <li
              key={t.id}
              className={`event ${selectedId === t.id ? "selected" : ""} ${
                startsBlock(i) ? "block-start" : ""
              }`}
            >
              <IcoEvent />
              <button
                type="button"
                className="title"
                onClick={() => onOpen(t.id)}
              >
                {t.title}
              </button>
              {itemIcons(t)}
              {t.recurrence && (
                <span
                  className="rec-icon"
                  title={`Recorrente (${t.recurrence})`}
                >
                  <IcoRepeat />
                </span>
              )}
              {due(t) && <span className="ev-due">{due(t)!.text}</span>}
              <button className="icon" title="Apagar" onClick={() => remove(t)}>
                <IcoX />
              </button>
            </li>
          ) : (
            <li
              key={t.id}
              className={`task ${t.completed_at ? "done" : ""} prio-${t.priority} ${selectedId === t.id ? "selected" : ""} ${
                // Em "Próximas Tarefas" (ordenada por prazo): mais espaço entre ontem / hoje / amanhã / outras / sem data
                startsBlock(i) ? "block-start" : ""
              }`}
            >
              {t.is_note ? (
                <span className="note-icon" title="Nota" aria-label="Nota">
                  {t.icon && FOLDER_ICONS[t.icon] ? (
                    (() => {
                      const C = FOLDER_ICONS[t.icon!].Icon;
                      return <C />;
                    })()
                  ) : (
                    <IcoNote />
                  )}
                </span>
              ) : (
                <input
                  type="checkbox"
                  checked={!!t.completed_at}
                  onChange={() =>
                    t.completed_at ? reopenTask(t.id) : completeTask(t)
                  }
                  aria-label="Concluir"
                />
              )}
              <div className="body">
                <div className="line1">
                  <button
                    type="button"
                    className="title"
                    onClick={() => onOpen(t.id)}
                  >
                    {t.title}
                  </button>
                  {/* Ícones de link/local/anexo logo após o título, depois a recorrência e a data */}
                  {itemIcons(t)}
                  {t.recurrence && (
                    <span
                      className="rec-icon"
                      title={`Recorrente (${t.recurrence})`}
                    >
                      <IcoRepeat />
                    </span>
                  )}
                  {due(t) && (
                    <span
                      className={`due-inline ${due(t)!.tone === "overdue" ? "overdue" : due(t)!.tone === "today" ? "due-today" : ""}`}
                    >
                      {due(t)!.text}
                    </span>
                  )}
                </div>
                {plainFirstLine(t.description) && (
                  <div className="line2">
                    <span className="desc">
                      {plainFirstLine(t.description)}
                    </span>
                  </div>
                )}
                <div className="meta">
                  {due(t) && (
                    <span
                      className={due(t)!.tone === "overdue" ? "overdue" : ""}
                    >
                      <IcoClock /> {due(t)!.text}
                    </span>
                  )}
                  {t.recurrence && (
                    <span>
                      <IcoRepeat /> {t.recurrence}
                    </span>
                  )}
                  {parseLinks(t.link).map((l, i) => (
                    <a
                      key={`l${i}`}
                      href={l}
                      target="_blank"
                      rel="noreferrer noopener"
                    >
                      <IcoLink /> link{i > 0 ? ` ${i + 1}` : ""}
                    </a>
                  ))}
                  {parsePlaces(t).map((pl, i) => (
                    <a
                      key={`p${i}`}
                      href={mapsUrl(pl.lat, pl.lon)}
                      target="_blank"
                      rel="noreferrer noopener"
                    >
                      <IcoPin /> {pl.label || "local"}
                    </a>
                  ))}
                  {t.att_count > 0 && (
                    <span>
                      <IcoClip /> {t.att_count}
                    </span>
                  )}
                  {t.completed_at && (
                    <span>
                      <IcoCheck />{" "}
                      {new Date(t.completed_at).toLocaleDateString("pt-BR")}
                    </span>
                  )}
                </div>
              </div>
              {!t.is_note && (
                <select
                  value={t.priority ?? "normal"}
                  onChange={(e) =>
                    setPriority(t.id, e.target.value as Priority)
                  }
                  title="Prioridade"
                >
                  {PRIORITIES.map((p) => (
                    <option key={p} value={p}>
                      {p}
                    </option>
                  ))}
                </select>
              )}
              <button
                className="icon"
                title="Apagar"
                onClick={async () => {
                  if (
                    !confirm(
                      "Mandar para a lixeira? Os anexos vão junto e podem ser restaurados.",
                    )
                  )
                    return;
                  await deleteTask(t.id);
                  onDeleted(t.id);
                }}
              >
                <IcoX />
              </button>
            </li>
          ),
        )}
      </ul>
    </section>
  );
}
