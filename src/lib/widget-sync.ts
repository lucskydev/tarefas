// Envia ao widget do Android a lista de "Próximas Tarefas" (vencidas, hoje, amanhã e sem data).
// Só faz algo dentro do app Android; no navegador não tem efeito.
import { Capacitor, registerPlugin } from '@capacitor/core';
import { db } from './powersync-db';

interface WidgetBridge {
  setTasks(opts: { json: string }): Promise<void>;
}

const MAX_ITEMS = 40;
const bridge = Capacitor.isNativePlatform() ? registerPlugin<WidgetBridge>('WidgetBridge') : null;

// Ao sair da conta: esvazia o widget.
export async function clearWidget() {
  try {
    await bridge?.setTasks({ json: '[]' });
  } catch {
    /* ignora */
  }
}

function fmtDue(iso: string | null, hasTime: number | null): { due: string; overdue: boolean } {
  if (!iso) return { due: '', overdue: false };
  const d = new Date(iso);
  const start = new Date();
  start.setHours(0, 0, 0, 0);
  const days = Math.round((new Date(d).setHours(0, 0, 0, 0) - start.getTime()) / 86400000);
  const time = hasTime ? ' ' + d.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' }) : '';
  const label = days === 0 ? 'Hoje' : days === 1 ? 'Amanhã' : d.toLocaleDateString('pt-BR');
  const overdue = days < 0 || (days === 0 && !!hasTime && d.getTime() < Date.now());
  return { due: label + time, overdue };
}

export function startWidgetSync(): () => void {
  if (!bridge) return () => {};
  const b: WidgetBridge = bridge;
  let stopped = false;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let last = '';

  async function push() {
    try {
      const end = new Date();
      end.setHours(0, 0, 0, 0);
      end.setDate(end.getDate() + 2);
      const rows = await db.getAll<{ title: string; priority: string; due_at: string | null; due_has_time: number | null }>(
        `SELECT title, priority, due_at, due_has_time FROM tsk_tasks
          WHERE deleted_at IS NULL AND completed_at IS NULL AND coalesce(is_note, 0) = 0
            AND (due_at IS NULL OR due_at < ?)
          ORDER BY (due_at IS NULL), due_at,
                   CASE priority WHEN 'alta' THEN 0 WHEN 'normal' THEN 1 ELSE 2 END, created_at
          LIMIT ?`,
        [end.toISOString(), MAX_ITEMS]
      );
      const json = JSON.stringify(
        rows.map((r) => ({ title: r.title, priority: r.priority ?? 'normal', ...fmtDue(r.due_at, r.due_has_time) }))
      );
      if (json !== last && !stopped) {
        last = json;
        await b.setTasks({ json });
      }
    } catch (e) {
      console.error('Widget: falha ao atualizar', e);
    }
  }

  // Atualiza (com pequena espera) a cada mudança nas tarefas e de tempos em tempos (virada do dia).
  const schedule = () => {
    clearTimeout(timer);
    timer = setTimeout(push, 400);
  };
  const abort = new AbortController();
  db.onChange({ onChange: schedule }, { tables: ['tsk_tasks'], signal: abort.signal });
  const interval = setInterval(push, 10 * 60 * 1000);
  void push();

  return () => {
    stopped = true;
    abort.abort();
    clearTimeout(timer);
    clearInterval(interval);
  };
}
