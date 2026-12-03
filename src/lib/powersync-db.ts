// Ponto único de acesso ao banco local + sincronização.
import { PowerSyncDatabase } from "@powersync/web";
import { AppSchema } from "./schema";
import { SupabaseConnector } from "./connector";

export const connector = new SupabaseConnector();

export const db = new PowerSyncDatabase({
  schema: AppSchema,
  database: { dbFilename: "tarefas.db" },
});

// Chame depois do login. Funciona offline: o banco local abre sempre,
// e a sincronização retoma sozinha quando a rede voltar.
export async function startSync() {
  await db.init();
  await db.connect(connector);
}

export async function stopSync() {
  await db.disconnect();
}
