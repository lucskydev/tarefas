// Ponte com o widget do Android ("Tarefas": vencidas, hoje, próximos 2 dias e sem data).
// Dois caminhos levam dados ao widget:
//   1. app aberto  -> este arquivo manda a lista a cada mudança no banco local;
//   2. app fechado -> o próprio widget busca no Supabase (WidgetSync.java) com uma chave só de leitura,
//      criada aqui e guardada no aparelho (no banco fica apenas o hash, em tsk_widget_tokens).
// Só faz algo dentro do app Android; no navegador não tem efeito.
import { Capacitor, registerPlugin } from "@capacitor/core";
import { connector, db } from "./powersync-db";
import { dueParts } from "./due";

interface WidgetBridge {
  setTasks(opts: {
    json: string;
    pending: number;
    synced: boolean;
  }): Promise<void>;
  getSync(): Promise<{ token: string }>;
  setSync(opts: { url: string; key: string; token: string }): Promise<void>;
}

const bridge = Capacitor.isNativePlatform()
  ? registerPlugin<WidgetBridge>("WidgetBridge")
  : null;

const HORIZON_DAYS = 20;
const RESEND_MS = 5 * 60 * 1000;
const TOKENS = "tsk_widget_tokens";

const hex = (b: Uint8Array) =>
  [...b].map((x) => x.toString(16).padStart(2, "0")).join("");
const sha256 = async (s: string) =>
  hex(
    new Uint8Array(
      await crypto.subtle.digest("SHA-256", new TextEncoder().encode(s)),
    ),
  );

// Garante que este aparelho tem a chave de leitura do widget.
async function ensureToken(b: WidgetBridge) {
  if (!navigator.onLine || (await b.getSync()).token) return;
  const token = hex(crypto.getRandomValues(new Uint8Array(32)));
  const { error } = await connector.client
    .from(TOKENS)
    .insert({ token_hash: await sha256(token) });
  if (error) throw new Error(error.message);
  await b.setSync({
    url: import.meta.env.VITE_SUPABASE_URL as string,
    key: import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY as string,
    token,
  });
  // Limpa chaves de instalações antigas (sem uso há 90 dias).
  const old = new Date(Date.now() - 90 * 86_400_000).toISOString();
  await connector.client.from(TOKENS).delete().lt("last_used_at", old);
}

// Ao sair da conta: esvazia o widget e invalida a chave dele.
export async function clearWidget() {
  if (!bridge) return;
  try {
    const { token } = await bridge.getSync();
    await bridge.setSync({ url: "", key: "", token: "" });
    await bridge.setTasks({ json: "[]", pending: 0, synced: false });
    if (token && navigator.onLine)
      await Promise.race([
        connector.client
          .from(TOKENS)
          .delete()
          .eq("token_hash", await sha256(token)),
        new Promise((r) => setTimeout(r, 4000)),
      ]);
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
  let lastSent = 0;

  async function push() {
    try {
      // Envia DADOS BRUTOS (datas) de tudo que pode aparecer nos próximos dias; o widget calcula
      // "Hoje/Amanhã/Atrasada" e os blocos sozinho ao ser desenhado (correto mesmo sem abrir o app).
      // Mesmo formato da função SQL tsk_widget_tarefas.
      const limit = new Date();
      limit.setHours(0, 0, 0, 0);
      limit.setDate(limit.getDate() + HORIZON_DAYS);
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
        const base = {
          title: r.title,
          priority: r.priority ?? "normal",
          event: !!r.is_event,
          rec: r.recurrence ?? "",
        };
        if (!r.due_at) return r.is_event ? [] : [base];
        const p = dueParts(r.due_at, r.due_has_time);
        if (p.y * 10000 + p.m * 100 + p.d > lim) return [];
        return [
          r.due_has_time
            ? { ...base, ms: Date.parse(r.due_at) }
            : { ...base, y: p.y, m: p.m, d: p.d },
        ];
      });
      const json = JSON.stringify(rows);
      // Com alterações ainda não enviadas, o widget não busca no servidor (mostraria dados antigos).
      const { count: pending } = await db.getUploadQueueStats();
      const st = db.currentStatus;
      const synced = !!st.connected && !!st.hasSynced && pending === 0;
      const sig = `${pending > 0}|${synced}|${json}`;
      if (stopped || (sig === last && Date.now() - lastSent < RESEND_MS))
        return;
      last = sig;
      lastSent = Date.now();
      await b.setTasks({ json, pending, synced });
    } catch (e) {
      console.error("Widget: falha ao atualizar", e);
    }
  }

  const token = () =>
    ensureToken(b).catch((e) => console.warn("Widget: chave não criada", e));

  // Atualiza (com pequena espera) a cada mudança nas tarefas ou na sincronização, e de tempos em tempos.
  const schedule = () => {
    clearTimeout(timer);
    timer = setTimeout(push, 400);
  };
  const abort = new AbortController();
  db.onChange(
    { onChange: schedule },
    { tables: ["tsk_tasks"], signal: abort.signal },
  );
  const offStatus = db.registerListener({ statusChanged: schedule });
  const interval = setInterval(
    () => {
      void push();
      void token();
    },
    10 * 60 * 1000,
  );
  window.addEventListener("online", token);
  void push();
  void token();

  return () => {
    stopped = true;
    abort.abort();
    offStatus?.();
    window.removeEventListener("online", token);
    clearTimeout(timer);
    clearInterval(interval);
  };
}
