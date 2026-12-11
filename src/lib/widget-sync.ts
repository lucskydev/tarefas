// Envia ao widget do Android a lista de "Próximas Tarefas" (vencidas, hoje, os próximos 2 dias e sem data).
// Só faz algo dentro do app Android; no navegador não tem efeito.
import { Capacitor, registerPlugin } from "@capacitor/core";
import { db } from "./powersync-db";
import { dueParts } from "./due";

interface WidgetBridge {
  setTasks(opts: { json: string }): Promise<void>;
}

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
      // Envia DADOS BRUTOS (datas) de tudo que pode aparecer nos próximos dias; o widget calcula
      // "Hoje/Amanhã/Atrasada" e os blocos sozinho ao ser desenhado (correto mesmo sem abrir o app).
      const limit = new Date();
      limit.setHours(0, 0, 0, 0);
      limit.setDate(limit.getDate() + 20);
      const lim =
        limit.getFullYear() * 10000 + limit.getMonth() * 100 + limit.getDate();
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
          ORDER BY (due_at IS NULL), due_at,
                   CASE priority WHEN 'alta' THEN 0 WHEN 'normal' THEN 1 ELSE 2 END, created_at`,
      );
      const rows = found.flatMap((r) => {
        if (!r.due_at)
          return r.is_event
            ? []
            : [
                {
                  title: r.title,
                  priority: r.priority ?? "normal",
                  event: false,
                  rec: r.recurrence ?? "",
                },
              ];
        const p = dueParts(r.due_at, r.due_has_time);
        if (p.y * 10000 + p.m * 100 + p.d > lim) return [];
        return [
          {
            title: r.title,
            priority: r.priority ?? "normal",
            event: !!r.is_event,
            rec: r.recurrence ?? "",
            y: p.y,
            m: p.m,
            d: p.d,
            ...(r.due_has_time ? { hh: p.hh, mm: p.mm } : {}),
          },
        ];
      });
      const json = JSON.stringify(rows);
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
