// Envia ao widget do Android a lista de "Próximas Tarefas" (vencidas, hoje, os próximos 2 dias e sem data).
// Só faz algo dentro do app Android; no navegador não tem efeito.
import { Capacitor, registerPlugin } from "@capacitor/core";
import { db } from "./powersync-db";
import { dueGroup, dueInfo, localDateStr } from "./due";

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
      const rows = await db.getAll<{
        title: string;
        priority: string;
        due_at: string | null;
        due_has_time: number | null;
        recurrence: string | null;
      }>(
        `SELECT title, priority, due_at, due_has_time, recurrence FROM tsk_tasks
          WHERE deleted_at IS NULL AND completed_at IS NULL AND coalesce(is_note, 0) = 0 AND coalesce(is_event, 0) = 0
            AND (due_at IS NULL OR (coalesce(due_has_time, 0) = 0 AND date(due_at) <= ?) OR (due_has_time = 1 AND due_at < ?))
          ORDER BY (due_at IS NULL), due_at,
                   CASE priority WHEN 'alta' THEN 0 WHEN 'normal' THEN 1 ELSE 2 END, created_at
          LIMIT ?`,
        [localDateStr(2), end.toISOString(), MAX_ITEMS],
      );
      const json = JSON.stringify(
        rows.map((r, i) => {
          const d = dueInfo(r.due_at, r.due_has_time);
          // Recorrente: o ícone vem antes da data.
          const due = d
            ? `${r.recurrence ? "🔁 " : ""}${d.text}`
            : r.recurrence
              ? "🔁"
              : "";
          // Início de bloco (ontem / hoje / amanhã / outras / sem data): o widget dá um respiro maior.
          const prev = i > 0 ? rows[i - 1] : null;
          const block =
            !!prev &&
            dueGroup(dueInfo(prev.due_at, prev.due_has_time)) !== dueGroup(d);
          return {
            title: r.title,
            priority: r.priority ?? "normal",
            due,
            tone: d?.tone ?? "normal",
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
