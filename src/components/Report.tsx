import { useMemo, useState } from "react";
import { useQuery } from "@powersync/react";
import type { TskFolder } from "../lib/schema";
import {
  countByPriority,
  downloadCsv,
  fmtDate,
  fmtDue,
  groupRows,
  monthRange,
  toBounds,
  yearRange,
  type GroupMode,
  type ReportRow,
} from "../lib/report";
import { IcoRepeat } from "./icons";

export default function Report() {
  const thisYear = new Date().getFullYear();
  const [range, setRange] = useState(yearRange(thisYear));
  const [folder, setFolder] = useState<string>("all"); // 'all' | 'none' | id
  const [priority, setPriority] = useState<string>("all");
  const [mode, setMode] = useState<GroupMode>("pasta");

  const { data: folders } = useQuery<TskFolder & { id: string }>(
    `SELECT * FROM tsk_folders WHERE deleted_at IS NULL ORDER BY sort_order, lower(name)`,
  );

  const valid = !!range.from && !!range.to && range.from <= range.to;
  const [start, end] = valid ? toBounds(range.from, range.to) : ["", ""];

  const where = [
    "t.deleted_at IS NULL",
    "t.completed_at IS NOT NULL",
    "t.completed_at >= ?",
    "t.completed_at < ?",
  ];
  const params: unknown[] = [start, end];
  if (folder === "none") where.push("t.folder_id IS NULL");
  else if (folder !== "all") {
    where.push("t.folder_id = ?");
    params.push(folder);
  }
  if (priority !== "all") {
    where.push("t.priority = ?");
    params.push(priority);
  }

  const { data: rows } = useQuery<ReportRow>(
    valid
      ? `SELECT t.id, t.title, t.description, t.priority, t.due_at, t.due_has_time, t.recurrence, t.link,
                t.completed_at, f.name AS folder_name
           FROM tsk_tasks t LEFT JOIN tsk_folders f ON f.id = t.folder_id AND f.deleted_at IS NULL
          WHERE ${where.join(" AND ")}
          ORDER BY t.completed_at`
      : `SELECT 1 WHERE 0`,
    valid ? params : [],
  );

  const groups = useMemo(() => groupRows(rows, mode), [rows, mode]);
  const byPrio = useMemo(() => countByPriority(rows), [rows]);
  const periodLabel = valid
    ? `${fmtDate(start)} a ${fmtDate(range.to + "T12:00:00")}`
    : "";

  return (
    <div className="report">
      <section className="card no-print filters">
        <h2>Relatório de tarefas concluídas</h2>
        <div className="inline">
          <button
            className="ghost"
            onClick={() => setRange(yearRange(thisYear))}
          >
            {thisYear}
          </button>
          <button
            className="ghost"
            onClick={() => setRange(yearRange(thisYear - 1))}
          >
            {thisYear - 1}
          </button>
          <button className="ghost" onClick={() => setRange(monthRange())}>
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
          <label>
            Agrupar por
            <select
              value={mode}
              onChange={(e) => setMode(e.target.value as GroupMode)}
            >
              <option value="pasta">pasta</option>
              <option value="mes">mês</option>
              <option value="nenhum">sem agrupamento</option>
            </select>
          </label>
        </div>
        {!valid && (
          <p className="error">
            Período inválido: a data inicial deve ser anterior ou igual à final.
          </p>
        )}
        <div className="inline actions">
          <button
            className="ghost"
            disabled={!rows.length}
            onClick={() =>
              downloadCsv(
                rows,
                `tarefas-concluidas-${range.from}_${range.to}.csv`,
              )
            }
          >
            Exportar CSV
          </button>
          <button disabled={!rows.length} onClick={() => window.print()}>
            Imprimir / salvar PDF
          </button>
        </div>
      </section>

      <article className="sheet">
        <h2 className="print-title">Tarefas concluídas</h2>
        {valid && <p className="period">Período: {periodLabel}</p>}
        <p className="summary">
          <strong>{rows.length}</strong> tarefa(s) concluída(s)
          {rows.length > 0 && (
            <>
              {" "}
              — alta: {byPrio.alta ?? 0} · normal: {byPrio.normal ?? 0} · baixa:{" "}
              {byPrio.baixa ?? 0}
            </>
          )}
        </p>
        {rows.length === 0 && valid && (
          <p className="empty">Nenhuma tarefa concluída neste período.</p>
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
                  <th>Concluída</th>
                  <th>Título</th>
                  {mode !== "pasta" && <th>Pasta</th>}
                  <th>Prior.</th>
                  <th>Prazo</th>
                </tr>
              </thead>
              <tbody>
                {g.rows.map((r) => (
                  <tr key={r.id}>
                    <td>{fmtDate(r.completed_at)}</td>
                    <td>
                      {r.title}
                      {r.recurrence && (
                        <small>
                          {" "}
                          <IcoRepeat /> {r.recurrence}
                        </small>
                      )}
                      {r.description && (
                        <div className="desc">{r.description}</div>
                      )}
                    </td>
                    {mode !== "pasta" && (
                      <td>{r.folder_name ?? "Sem pasta"}</td>
                    )}
                    <td>{r.priority}</td>
                    <td>{fmtDue(r.due_at, r.due_has_time)}</td>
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
