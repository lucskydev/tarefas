import { useQuery } from "@powersync/react";
import type { TskTask } from "../lib/schema";
import { parseLinks, parsePlaces } from "../lib/tasks";
import { mapsUrl } from "../lib/files-utils";
import { dueGroup, dueInfo, localDateStr } from "../lib/due";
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
} from "./icons";

// Sem maiúsculas e sem acentos, para "acao" achar "Ação".
const norm = (x: string) =>
  x
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase();

type Row = TskTask & { id: string; att_count: number };

const PRIORITIES: Priority[] = ["alta", "normal", "baixa"];

const blockOf = (t: Row) => dueGroup(due(t));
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
  const where: string[] = ["t.deleted_at IS NULL"];
  const params: unknown[] = [];
  let order = `(t.completed_at IS NOT NULL),
               CASE t.priority WHEN 'alta' THEN 0 WHEN 'normal' THEN 1 ELSE 2 END,
               (t.due_at IS NULL), t.due_at, t.created_at`;

  // Notas só aparecem no item "Notas" e dentro das pastas; nunca nas listas de tarefas.
  const NOTE = "coalesce(t.is_note, 0) = 1";
  const TASK = "coalesce(t.is_note, 0) = 0";
  if (folder === "notes") {
    where.push(NOTE);
    order = "lower(t.title), t.title";
  } else if (folder === "done") {
    where.push("t.completed_at IS NOT NULL", TASK);
    order = "t.completed_at DESC";
  } else {
    where.push("t.completed_at IS NULL");
    if (!isFolderId(folder)) where.push(TASK);
    if (folder === "none") where.push("t.folder_id IS NULL");
    else if (isFolderId(folder)) {
      where.push("t.folder_id = ?");
      params.push(folder);
    } else if (folder === "next") {
      // Vencidas, de hoje e de amanhã (por data); depois as sem data.
      // Sem hora: compara a data de calendário (UTC). Com hora: compara o instante com o início de depois de amanhã.
      const end = new Date();
      end.setHours(0, 0, 0, 0);
      end.setDate(end.getDate() + 2);
      where.push(
        "(t.due_at IS NULL OR (coalesce(t.due_has_time, 0) = 0 AND date(t.due_at) <= ?) OR (t.due_has_time = 1 AND t.due_at < ?))",
      );
      params.push(localDateStr(1), end.toISOString());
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

  const tasks = searching
    ? allRows.filter(
        (t) =>
          norm(t.title ?? "").includes(query) ||
          norm(t.description ?? "").includes(query),
      )
    : allRows;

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
        {tasks.map((t, i) => (
          <li
            key={t.id}
            className={`task ${t.completed_at ? "done" : ""} prio-${t.priority} ${selectedId === t.id ? "selected" : ""} ${
              // Em "Próximas Tarefas" (ordenada por prazo): mais espaço entre ontem / hoje / amanhã / outras / sem data
              folder === "next" &&
              !searching &&
              i > 0 &&
              blockOf(tasks[i - 1]) !== blockOf(t)
                ? "block-start"
                : ""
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
                {/* Prazo à direita do título; para tarefas recorrentes, o ícone vem antes da data */}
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
              {(t.description?.split(/\r?\n/)[0].trim() ||
                t.att_count > 0 ||
                t.link ||
                t.latitude !== null) && (
                <div className="line2">
                  <span className="desc">
                    {t.description?.split(/\r?\n/)[0].trim()
                      ? t.description.split(/\r?\n/)[0]
                      : ""}
                  </span>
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
                </div>
              )}
              <div className="meta">
                {due(t) && (
                  <span className={due(t)!.tone === "overdue" ? "overdue" : ""}>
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
                onChange={(e) => setPriority(t.id, e.target.value as Priority)}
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
        ))}
      </ul>
    </section>
  );
}
