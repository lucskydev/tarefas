import { useEffect, useState } from "react";
import { useQuery } from "@powersync/react";
import { dueParts } from "../lib/due";

// Calendário de fundo (telas largas, só no site): mês atual e o seguinte, com um pontinho nos dias que têm
// evento (cor dos eventos) e/ou tarefa com data (cor de destaque). Fica atrás do painel de edição.
const MONTHS = [
  "janeiro",
  "fevereiro",
  "março",
  "abril",
  "maio",
  "junho",
  "julho",
  "agosto",
  "setembro",
  "outubro",
  "novembro",
  "dezembro",
];
const WEEK = ["D", "S", "T", "Q", "Q", "S", "S"];

interface Row {
  due_at: string;
  due_has_time: number | null;
  is_event: number | null;
}

const key = (y: number, m: number, d: number) => `${y}-${m}-${d}`;

export default function CalendarPanel() {
  const { data } = useQuery<Row>(
    `SELECT due_at, due_has_time, coalesce(is_event, 0) AS is_event FROM tsk_tasks
      WHERE deleted_at IS NULL AND due_at IS NOT NULL AND coalesce(is_note, 0) = 0
        AND (is_event = 1 OR completed_at IS NULL)`,
  );

  // Atualiza na virada do dia.
  const [now, setNow] = useState(new Date());
  useEffect(() => {
    const t = setInterval(() => setNow(new Date()), 60_000);
    return () => clearInterval(t);
  }, []);

  const events = new Set<string>();
  const tasks = new Set<string>();
  for (const r of data) {
    const p = dueParts(r.due_at, r.due_has_time);
    (r.is_event ? events : tasks).add(key(p.y, p.m, p.d));
  }

  const months = [-1, 0, 1, 2].map(
    (i) => new Date(now.getFullYear(), now.getMonth() + i, 1),
  );

  return (
    <aside className="calendar-panel card" aria-label="Calendário">
      <div className="cal-months">
        {months.map((first) => {
          const y = first.getFullYear();
          const m = first.getMonth();
          const days = new Date(y, m + 1, 0).getDate();
          const cells: (number | null)[] = [
            ...Array(first.getDay()).fill(null),
            ...Array.from({ length: days }, (_, i) => i + 1),
          ];
          return (
            <section key={`${y}-${m}`} className="cal-month">
              <h3>
                {MONTHS[m]} de {y}
              </h3>
              <div className="cal-grid">
                {WEEK.map((w, i) => (
                  <span key={`w${i}`} className="cal-wd">
                    {w}
                  </span>
                ))}
                {cells.map((d, i) => {
                  if (d === null) return <span key={`e${i}`} />;
                  const k = key(y, m, d);
                  const isToday =
                    d === now.getDate() &&
                    m === now.getMonth() &&
                    y === now.getFullYear();
                  const ev = events.has(k);
                  const tk = tasks.has(k);
                  return (
                    <span
                      key={k}
                      className={`cal-day${isToday ? " today" : ""}`}
                      title={
                        [ev && "evento", tk && "tarefa"]
                          .filter(Boolean)
                          .join(" e ") || undefined
                      }
                    >
                      {d}
                      <i className="cal-marks">
                        {ev && <b className="ev" />}
                        {tk && <b className="tk" />}
                      </i>
                    </span>
                  );
                })}
              </div>
            </section>
          );
        })}
      </div>
      <p className="cal-legend">
        <b className="ev" /> evento <b className="tk" /> tarefa
      </p>
    </aside>
  );
}
