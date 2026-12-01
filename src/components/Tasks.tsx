import { useQuery } from "@powersync/react";
import type { TskTask } from "../lib/schema";
import { isFolderId, type FolderSelection } from "./Folders";
import {
  completeTask,
  deleteTask,
  reopenTask,
  setPriority,
  type Priority,
} from "../lib/tasks";

// Sem maiúsculas e sem acentos, para "acao" achar "Ação".
const norm = (x: string) =>
  x
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase();

type Row = TskTask & { id: string; att_count: number };

const PRIORITIES: Priority[] = ["alta", "normal", "baixa"];

function fmtDue(t: Row): string | null {
  if (!t.due_at) return null;
  const d = new Date(t.due_at);
  return t.due_has_time
    ? d.toLocaleString("pt-BR", { dateStyle: "short", timeStyle: "short" })
    : d.toLocaleDateString("pt-BR");
}

// Situação do prazo. Sem hora, vale o dia inteiro: só está atrasada a partir do dia seguinte.
function dueState(t: Row): "overdue" | "today" | null {
  if (!t.due_at || t.completed_at) return null;
  const d = new Date(t.due_at);
  const startToday = new Date();
  startToday.setHours(0, 0, 0, 0);
  const startTomorrow = new Date(startToday);
  startTomorrow.setDate(startTomorrow.getDate() + 1);
  if (t.due_has_time) {
    if (d.getTime() < Date.now()) return "overdue";
  } else if (d < startToday) return "overdue";
  return d >= startToday && d < startTomorrow ? "today" : null;
}

const isOverdue = (t: Row) => dueState(t) === "overdue";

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
    order = "t.updated_at DESC";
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
      const end = new Date();
      end.setHours(0, 0, 0, 0);
      end.setDate(end.getDate() + 2); // início de depois de amanhã (hora local)
      where.push("(t.due_at IS NULL OR t.due_at < ?)");
      params.push(end.toISOString());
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
        {tasks.map((t) => (
          <li
            key={t.id}
            className={`task ${t.completed_at ? "done" : ""} prio-${t.priority} ${selectedId === t.id ? "selected" : ""}`}
          >
            {t.is_note ? (
              <span className="note-icon" title="Nota" aria-label="Nota">
                📝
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
                {/* Modo compacto (painel aberto): prazo ao lado do título e só o ícone de recorrência */}
                {fmtDue(t) && (
                  <span
                    className={`due-inline ${dueState(t) === "overdue" ? "overdue" : dueState(t) === "today" ? "due-today" : ""}`}
                  >
                    {fmtDue(t)}
                  </span>
                )}
                {t.recurrence && (
                  <span
                    className="rec-icon"
                    title={`Recorrente (${t.recurrence})`}
                  >
                    🔁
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
                    {t.link && <span title="Tem link">🔗</span>}
                    {t.latitude !== null && t.longitude !== null && (
                      <span title="Tem localização">📍</span>
                    )}
                    {t.att_count > 0 && (
                      <span title={`${t.att_count} anexo(s)`}>
                        📎{t.att_count > 1 ? t.att_count : ""}
                      </span>
                    )}
                  </span>
                </div>
              )}
              <div className="meta">
                {fmtDue(t) && (
                  <span className={isOverdue(t) ? "overdue" : ""}>
                    ⏰ {fmtDue(t)}
                  </span>
                )}
                {t.recurrence && <span>🔁 {t.recurrence}</span>}
                {t.link && (
                  <a href={t.link} target="_blank" rel="noreferrer noopener">
                    🔗 link
                  </a>
                )}
                {t.latitude !== null && t.longitude !== null && (
                  <a
                    href={`https://www.google.com/maps?q=${t.latitude},${t.longitude}`}
                    target="_blank"
                    rel="noreferrer noopener"
                  >
                    📍 {t.location_label || "local"}
                  </a>
                )}
                {t.att_count > 0 && <span>📎 {t.att_count}</span>}
                {t.completed_at && (
                  <span>
                    ✔ {new Date(t.completed_at).toLocaleDateString("pt-BR")}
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
              ×
            </button>
          </li>
        ))}
      </ul>
    </section>
  );
}
