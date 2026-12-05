// Conector PowerSync <-> Supabase.
// - fetchCredentials: entrega o JWT do Supabase Auth ao PowerSync (download).
// - uploadData: envia as escritas locais pendentes ao Postgres via API do
//   Supabase (supabase-js), respeitando o RLS (upload).

import {
  type AbstractPowerSyncDatabase,
  type CrudEntry,
  type PowerSyncBackendConnector,
  UpdateType,
} from "@powersync/web";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";

const SUPABASE_URL = import.meta.env.VITE_SUPABASE_URL as string;
const SUPABASE_KEY = import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY as string;
const POWERSYNC_URL = import.meta.env.VITE_POWERSYNC_URL as string;

// Colunas boolean no Postgres que no SQLite local são 0/1.
const BOOLEAN_COLUMNS = new Set(["due_has_time", "is_note", "is_event"]);

// Erros que nunca vão passar se repetidos (dados inválidos, violação de
// constraint, sem permissão). Descartamos a operação para não travar a fila.
const FATAL_RESPONSE_CODES = [/^22...$/, /^23...$/, /^42501$/];

function normalize(
  data: Record<string, unknown> | undefined,
  dropNulls = false,
) {
  if (!data) return {};
  const out: Record<string, unknown> = { ...data };
  if (dropNulls) {
    // Em inserções, colunas nulas são omitidas para os DEFAULTs do Postgres valerem.
    for (const k of Object.keys(out))
      if (out[k] === null || out[k] === undefined) delete out[k];
  }
  for (const col of BOOLEAN_COLUMNS) {
    if (col in out && out[col] !== null && out[col] !== undefined) {
      out[col] = Boolean(out[col]);
    }
  }
  return out;
}

// Chave onde o supabase-js guarda a sessão: sb-<ref do projeto>-auth-token.
function storedSessionKey(): string {
  return `sb-${new URL(SUPABASE_URL).hostname.split(".")[0]}-auth-token`;
}

// Lê, SEM rede, o usuário da sessão guardada no navegador (mesmo com o token de acesso já expirado).
// Serve para abrir o app offline: os dados vivem no banco local e o token é renovado quando a rede volta.
export function readStoredUserId(): string | null {
  try {
    const raw = localStorage.getItem(storedSessionKey());
    if (!raw) return null;
    const parsed = JSON.parse(raw) as {
      user?: { id?: unknown };
      refresh_token?: unknown;
    };
    const id = parsed?.user?.id;
    return typeof id === "string" && id && parsed.refresh_token ? id : null;
  } catch {
    return null;
  }
}

// Remove a sessão guardada neste navegador (usado ao sair, inclusive offline).
export function clearStoredSession() {
  try {
    localStorage.removeItem(storedSessionKey());
  } catch {
    /* sem acesso ao armazenamento: nada a limpar */
  }
}

export class SupabaseConnector implements PowerSyncBackendConnector {
  readonly client: SupabaseClient;

  constructor() {
    this.client = createClient(SUPABASE_URL, SUPABASE_KEY, {
      auth: { persistSession: true, autoRefreshToken: true },
    });
  }

  async fetchCredentials() {
    const {
      data: { session },
      error,
    } = await this.client.auth.getSession();
    if (error) throw error;
    if (!session) throw new Error("Não autenticado: faça login primeiro.");

    return {
      endpoint: POWERSYNC_URL,
      token: session.access_token,
      expiresAt: session.expires_at
        ? new Date(session.expires_at * 1000)
        : undefined,
    };
  }

  async uploadData(database: AbstractPowerSyncDatabase): Promise<void> {
    const transaction = await database.getNextCrudTransaction();
    if (!transaction) return;

    let lastOp: CrudEntry | null = null;
    try {
      for (const op of transaction.crud) {
        lastOp = op;
        const table = this.client.from(op.table);
        let result;

        switch (op.op) {
          case UpdateType.PUT:
            // Inserção (ou upsert). user_id vem do DEFAULT auth.uid() no banco.
            result = await table.upsert({
              ...normalize(op.opData, true),
              id: op.id,
            });
            break;
          case UpdateType.PATCH:
            result = await table.update(normalize(op.opData)).eq("id", op.id);
            break;
          case UpdateType.DELETE:
            // O app usa exclusão lógica (deleted_at); isto é só para DELETE real.
            result = await table.delete().eq("id", op.id);
            break;
        }

        if (result?.error) {
          throw new Error(
            `Falha em ${op.op} ${op.table}/${op.id}: ${result.error.message}`,
            { cause: result.error },
          );
        }
      }
      await transaction.complete();
    } catch (ex: unknown) {
      const code = ((ex as { cause?: { code?: string } })?.cause?.code ??
        "") as string;
      if (FATAL_RESPONSE_CODES.some((re) => re.test(code))) {
        console.error("Operação descartada (erro irrecuperável):", lastOp, ex);
        await transaction.complete(); // remove da fila para não bloquear as demais
      } else {
        throw ex; // erro transitório (rede, etc.): o PowerSync tenta de novo
      }
    }
  }
}
