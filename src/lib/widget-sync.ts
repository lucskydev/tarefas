// Envia ao widget do Android a lista de "Próximas Tarefas" (vencidas, hoje, os próximos 2 dias e sem data).
// Só faz algo dentro do app Android; no navegador não tem efeito.
import { Capacitor, registerPlugin } from "@capacitor/core";
import { db } from "./powersync-db";
import { dueInfo, dueParts, localDateStr } from "./due";

interface WidgetBridge {
  setTasks(opts: { json: string }): Promise<void>;
}

const MAX_ITEMS = 40;
const bridge = Capacitor.isNativePlatform()
  ? registerPlugin<WidgetBridge>("WidgetBridge")
  : null;

// Ao sair da conta: esvazia o widget.
export async function clearWidget() {
  try {
    await bridge?.setTasks({ json: "[]" });
  } catch {
    /* ignora */
  }
}

export function startWidgetSync(): () => void {
  if (!bridge) return () => {};
  const b: WidgetBridge = bridge;
  let stopped = false;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let last = "";

  async function push() {
    try {
      const end = new Date();
      end.setHours(0, 0, 0, 0);
      end.setDate(end.getDate() + 3);
      const today = localDateStr(0);
      const startToday = new Date();
      startToday.setHours(0, 0, 0, 0);
      // Mesma regra de "Próximas Tarefas" no app: tarefas vencidas/hoje/próximos 2 dias/sem data
      // e eventos de hoje até daqui a 2 dias (antes das tarefas do mesmo dia).
      const found = await db.getAll<{
        title: string;
        priority: string;
        due_at: string | null;
        due_has_time: number | null;
        recurrence: string | null;
        is_event: number | null;
      }>(
        `SELECT title, priority, due_at, due_has_time, recurrence, coalesce(is_event, 0) AS is_event FROM tsk_tasks
          WHERE deleted_at IS NULL AND completed_at IS NULL AND coalesce(is_note, 0) = 0
            AND (
              (coalesce(is_event, 0) = 0 AND (due_at IS NULL
                 OR (coalesce(due_has_time, 0) = 0 AND date(due_at) <= ?) OR (due_has_time = 1 AND due_at < ?)))
              OR (is_event = 1 AND due_at IS NOT NULL
                 AND ((coalesce(due_has_time, 0) = 0 AND date(due_at) >= ? AND date(due_at) <= ?)
                   OR (due_has_time = 1 AND due_at >= ? AND due_at < ?)))
            )
          ORDER BY (due_at IS NULL), due_at,
                   CASE priority WHEN 'alta' THEN 0 WHEN 'normal' THEN 1 ELSE 2 END, created_at`,
        [
          localDateStr(2),
          end.toISOString(),
          today,
          localDateStr(2),
          startToday.toISOString(),
          end.toISOString(),
        ],
      );
      const dayKey = (r: {
        due_at: string | null;
        due_has_time: number | null;
      }) => {
        if (!r.due_at) return Number.MAX_SAFE_INTEGER;
        const p = dueParts(r.due_at, r.due_has_time);
        return p.y * 10000 + p.m * 100 + p.d;
      };
      const rows = found
        .sort(
          (a, b) =>
            dayKey(a) - dayKey(b) || (b.is_event ?? 0) - (a.is_event ?? 0),
        )
        .slice(0, MAX_ITEMS);
      const group = (r: (typeof rows)[number]) => {
        const d = dueInfo(r.due_at, r.due_has_time);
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
      const json = JSON.stringify(
        rows.map((r, i) => {
          const d = dueInfo(r.due_at, r.due_has_time);
          const due = d
            ? `${r.recurrence ? "🔁 " : ""}${d.text}`
            : r.recurrence
              ? "🔁"
              : "";
          const block = i > 0 && group(rows[i - 1]) !== group(r);
          return {
            title: r.title,
            priority: r.priority ?? "normal",
            due,
            tone: r.is_event ? "normal" : (d?.tone ?? "normal"),
            event: !!r.is_event,
            block,
          };
        }),
      );
      if (json !== last && !stopped) {
        last = json;
        await b.setTasks({ json });
      }
    } catch (e) {
      console.error("Widget: falha ao atualizar", e);
    }
  }

  // Atualiza (com pequena espera) a cada mudança nas tarefas e de tempos em tempos (virada do dia).
  const schedule = () => {
    clearTimeout(timer);
    timer = setTimeout(push, 400);
  };
  const abort = new AbortController();
  db.onChange(
    { onChange: schedule },
    { tables: ["tsk_tasks"], signal: abort.signal },
  );
  const interval = setInterval(push, 10 * 60 * 1000);
  void push();

  return () => {
    stopped = true;
    abort.abort();
    clearTimeout(timer);
    clearInterval(interval);
  };
}
