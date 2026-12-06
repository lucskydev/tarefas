import { useMemo, useState } from "react";
import { useQuery } from "@powersync/react";
import type { TskFolder } from "../lib/schema";
import {
  countByPriority,
  downloadCsv,
  fmtRef,
  fmtDue,
  groupRows,
  kindLabel,
  monthRange,
  refDate,
  yearRange,
  type GroupMode,
  type ReportRow,
} from "../lib/report";
import { IcoRepeat } from "./icons";

type Kind = "tarefas" | "notas";

// Relatório completo: tarefas (concluídas e não concluídas) e eventos, ou um relatório à parte só de notas.
// A data usada nos filtros: conclusão (concluídas), prazo (não concluídas), data do evento, última alteração (notas).
export default function Report() {
  const thisYear = new Date().getFullYear();
  const [kind, setKind] = useState<Kind>("tarefas");
  const [showDone, setShowDone] = useState(true);
  const [showPending, setShowPending] = useState(true);
  const [showEvents, setShowEvents] = useState(true);
  const [range, setRange] = useState({ from: "", to: "" }); // vazio = sem filtro de datas
  const [folder, setFolder] = useState<string>("all"); // 'all' | 'none' | id
  const [priority, setPriority] = useState<string>("all");
  const [mode, setMode] = useState<GroupMode>("nenhum");

  const { data: folders } = useQuery<TskFolder & { id: string }>(
    `SELECT * FROM tsk_folders WHERE deleted_at IS NULL ORDER BY sort_order, lower(name)`,
  );

  const valid = !range.from || !range.to || range.from <= range.to;

  const where = ["t.deleted_at IS NULL"];
  const params: unknown[] = [];
  if (folder === "none") where.push("t.folder_id IS NULL");
  else if (folder !== "all") {
    where.push("t.folder_id = ?");
    params.push(folder);
  }

  const { data: all } = useQuery<ReportRow>(
    `SELECT t.id, t.title, t.description, t.priority, t.due_at, t.due_has_time, t.recurrence, t.link,
            t.completed_at, t.is_note, t.is_event, t.updated_at, f.name AS folder_name
       FROM tsk_tasks t LEFT JOIN tsk_folders f ON f.id = t.folder_id AND f.deleted_at IS NULL
      WHERE ${where.join(" AND ")}`,
    params,
  );

  const rows = useMemo(() => {
    const out: ReportRow[] = [];
    for (const r of all) {
      const isNote = !!r.is_note;
      const isEvent = !!r.is_event;
      if (kind === "notas" ? !isNote : isNote) continue;
      if (kind === "tarefas") {
        if (isEvent) {
          if (!showEvents) continue;
        } else if (r.completed_at) {
          if (!showDone) continue;
        } else if (!showPending) continue;
        if (!isEvent && priority !== "all" && r.priority !== priority) continue;
        if (isEvent && priority !== "all") continue; // eventos não têm prioridade
      }
      const ref = refDate(r);
      if ((range.from || range.to) && !ref) continue;
      if (range.from && ref! < range.from) continue;
      if (range.to && ref! > range.to) continue;
      out.push({ ...r, ref_date: ref });
    }
    // Por data (sem data no fim); no mesmo dia, eventos primeiro e depois por título.
    out.sort(
      (a, b) =>
        (a.ref_date ?? "9999").localeCompare(b.ref_date ?? "9999") ||
        (b.is_event ? 1 : 0) - (a.is_event ? 1 : 0) ||
        (a.title ?? "").localeCompare(b.title ?? "", "pt-BR"),
    );
    return out;
  }, [all, kind, showDone, showPending, showEvents, range, priority]);

  const groups = useMemo(() => groupRows(rows, mode), [rows, mode]);
  const tasksOnly = rows.filter((r) => !r.is_event && !r.is_note);
  const byPrio = useMemo(() => countByPriority(tasksOnly), [tasksOnly]);
  const nDone = rows.filter(
    (r) => !r.is_note && !r.is_event && r.completed_at,
  ).length;
  const nPending = tasksOnly.length - nDone;
  const nEvents = rows.filter((r) => r.is_event).length;

  const title =
    kind === "notas" ? "Relatório de notas" : "Relatório de tarefas e eventos";
  const periodLabel =
    range.from || range.to
      ? `${range.from ? fmtRef(range.from) : "início"} a ${range.to ? fmtRef(range.to) : "hoje em diante"}`
      : "todas as datas";
  const shown =
    kind === "notas"
      ? "notas"
      : [
          showDone && "concluídas",
          showPending && "não concluídas",
          showEvents && "eventos",
        ]
          .filter(Boolean)
          .join(", ") || "nada selecionado";
  const folderName =
    folder === "all"
      ? "todas as pastas"
      : folder === "none"
        ? "sem pasta"
        : (folders.find((f) => f.id === folder)?.name ?? "");

  const Toggle = ({
    on,
    set,
    label,
  }: {
    on: boolean;
    set: (v: boolean) => void;
    label: string;
  }) => (
    <button
      type="button"
      className={`ghost small ${on ? "on" : ""}`}
      aria-pressed={on}
      onClick={() => set(!on)}
    >
      {label}
    </button>
  );

  return (
    <div className="report">
      <section className="card no-print filters">
        <h2>Relatórios</h2>
        <div className="inline">
          <button
            className={`ghost small ${kind === "tarefas" ? "on" : ""}`}
            onClick={() => setKind("tarefas")}
          >
            Tarefas e eventos
          </button>
          <button
            className={`ghost small ${kind === "notas" ? "on" : ""}`}
            onClick={() => setKind("notas")}
          >
            Somente notas
          </button>
        </div>
        {kind === "tarefas" && (
          <div className="inline">
            <span className="due-label">Incluir</span>
            <Toggle on={showDone} set={setShowDone} label="Concluídas" />
            <Toggle
              on={showPending}
              set={setShowPending}
              label="Não concluídas"
            />
            <Toggle on={showEvents} set={setShowEvents} label="Eventos" />
          </div>
        )}
        <div className="inline">
          <span className="due-label">Período</span>
          <button
            className="ghost small"
            onClick={() => setRange({ from: "", to: "" })}
          >
            Tudo
          </button>
          <button
            className="ghost small"
            onClick={() => setRange(yearRange(thisYear))}
          >
            {thisYear}
          </button>
          <button
            className="ghost small"
            onClick={() => setRange(yearRange(thisYear - 1))}
          >
            {thisYear - 1}
          </button>
          <button
            className="ghost small"
            onClick={() => setRange(monthRange())}
          >
            Mês atual
          </button>
        </div>
        <div className="inline">
          <label>
            De
            <input
              type="date"
              value={range.from}
              onChange={(e) => setRange({ ...range, from: e.target.value })}
            />
          </label>
          <label>
            Até
            <input
              type="date"
              value={range.to}
              onChange={(e) => setRange({ ...range, to: e.target.value })}
            />
          </label>
          <label>
            Pasta
            <select value={folder} onChange={(e) => setFolder(e.target.value)}>
              <option value="all">Todas</option>
              <option value="none">Sem pasta</option>
              {folders.map((f) => (
                <option key={f.id} value={f.id}>
                  {f.name}
                </option>
              ))}
            </select>
          </label>
          {kind === "tarefas" && (
            <label>
              Prioridade
              <select
                value={priority}
                onChange={(e) => setPriority(e.target.value)}
              >
                <option value="all">Todas</option>
                <option value="alta">alta</option>
                <option value="normal">normal</option>
                <option value="baixa">baixa</option>
              </select>
            </label>
          )}
          <label>
            Agrupar por
            <select
              value={mode}
              onChange={(e) => setMode(e.target.value as GroupMode)}
            >
              <option value="nenhum">sem agrupamento</option>
              <option value="pasta">pasta</option>
              <option value="mes">mês</option>
            </select>
          </label>
        </div>
        <p className="hint">
          {kind === "notas"
            ? "A data das notas é a da última alteração."
            : "A data é a de conclusão (concluídas), o prazo (não concluídas) ou o dia do evento. Itens sem data só entram com o período em “Tudo”."}
        </p>
        {!valid && (
          <p className="error">
            Período inválido: a data inicial deve ser anterior ou igual à final.
          </p>
        )}
        <div className="inline actions">
          <button
            className="ghost"
            disabled={!rows.length || !valid}
            onClick={() =>
              downloadCsv(
                rows,
                `${kind === "notas" ? "notas" : "tarefas-eventos"}-${new Date().toISOString().slice(0, 10)}.csv`,
              )
            }
          >
            Exportar CSV
          </button>
          <button
            disabled={!rows.length || !valid}
            onClick={() => window.print()}
          >
            Imprimir / salvar PDF
          </button>
        </div>
      </section>

      <article className="sheet">
        <h2 className="print-title">{title}</h2>
        <p className="period">
          Período: {periodLabel} · Pasta: {folderName} · Incluindo: {shown}
        </p>
        <p className="summary">
          {kind === "notas" ? (
            <>
              <strong>{rows.length}</strong> nota(s)
            </>
          ) : (
            <>
              <strong>{rows.length}</strong> item(ns) — {nDone} concluída(s) ·{" "}
              {nPending} não concluída(s) · {nEvents} evento(s)
              {tasksOnly.length > 0 && (
                <>
                  {" "}
                  — prioridade alta: {byPrio.alta ?? 0} · normal:{" "}
                  {byPrio.normal ?? 0} · baixa: {byPrio.baixa ?? 0}
                </>
              )}
            </>
          )}
        </p>
        {rows.length === 0 && valid && (
          <p className="empty">Nada encontrado com estes filtros.</p>
        )}
        {groups.map((g) => (
          <section key={g.label || "todas"} className="group">
            {g.label && (
              <h3>
                {g.label} <small>({g.rows.length})</small>
              </h3>
            )}
            <table>
              <thead>
                <tr>
                  <th>Data</th>
                  {kind === "tarefas" && <th>Situação</th>}
                  <th>Título</th>
                  {mode !== "pasta" && <th>Pasta</th>}
                  {kind === "tarefas" && <th>Prior.</th>}
                  {kind === "tarefas" && <th>Prazo</th>}
                </tr>
              </thead>
              <tbody>
                {g.rows.map((r) => (
                  <tr key={r.id}>
                    <td>{fmtRef(r.ref_date) || "—"}</td>
                    {kind === "tarefas" && <td>{kindLabel(r)}</td>}
                    <td>
                      {r.title}
                      {r.recurrence && (
                        <small>
                          {" "}
                          <IcoRepeat /> {r.recurrence}
                        </small>
                      )}
                      {r.description && (
                        <div
                          className="desc"
                          style={
                            kind === "notas"
                              ? { whiteSpace: "pre-wrap" }
                              : undefined
                          }
                        >
                          {r.description}
                        </div>
                      )}
                    </td>
                    {mode !== "pasta" && (
                      <td>{r.folder_name ?? "Sem pasta"}</td>
                    )}
                    {kind === "tarefas" && (
                      <td>{r.is_event ? "" : r.priority}</td>
                    )}
                    {kind === "tarefas" && (
                      <td>{fmtDue(r.due_at, r.due_has_time)}</td>
                    )}
                  </tr>
                ))}
              </tbody>
            </table>
          </section>
        ))}
      </article>
    </div>
  );
}
