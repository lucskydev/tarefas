// Lixeira: restaurar ou excluir definitivamente tarefas/notas (com os anexos).
import { db } from "./powersync-db";
import { purgeAttachmentFiles } from "./files";
import type { TskAttachment } from "./schema";

// Volta da lixeira: a tarefa, os anexos que foram apagados junto com ela e a pasta (se também foi apagada).
export async function restoreTask(id: string) {
  const ts = new Date().toISOString();
  await db.writeTransaction(async (tx) => {
    const t = await tx.get<{
      deleted_at: string | null;
      folder_id: string | null;
    }>(`SELECT deleted_at, folder_id FROM tsk_tasks WHERE id = ?`, [id]);
    if (!t?.deleted_at) return;
    // Compara só até o segundo: o servidor pode devolver a data com outra precisão.
    await tx.execute(
      `UPDATE tsk_attachments SET deleted_at = NULL, updated_at = ?
        WHERE task_id = ? AND deleted_at IS NOT NULL AND substr(deleted_at, 1, 19) = substr(?, 1, 19)`,
      [ts, id, t.deleted_at],
    );
    if (t.folder_id) {
      await tx.execute(
        `UPDATE tsk_folders SET deleted_at = NULL, updated_at = ? WHERE id = ? AND deleted_at IS NOT NULL`,
        [ts, t.folder_id],
      );
    }
    await tx.execute(
      `UPDATE tsk_tasks SET deleted_at = NULL, updated_at = ? WHERE id = ?`,
      [ts, id],
    );
  });
}

// Exclusão sem volta: arquivos (Storage + cache local) e registros. Exige internet para limpar o Storage.
export async function purgeTasks(ids: string[]) {
  if (!ids.length) return;
  if (!navigator.onLine)
    throw new Error(
      "Sem internet: para excluir definitivamente é preciso estar online (os arquivos também são apagados do servidor).",
    );
  for (const id of ids) {
    const atts = await db.getAll<Pick<TskAttachment, "id" | "storage_path">>(
      `SELECT id, storage_path FROM tsk_attachments WHERE task_id = ?`,
      [id],
    );
    await purgeAttachmentFiles(atts);
    await db.writeTransaction(async (tx) => {
      await tx.execute(`DELETE FROM tsk_attachments WHERE task_id = ?`, [id]); // antes da tarefa (chave estrangeira)
      await tx.execute(`DELETE FROM tsk_tasks WHERE id = ?`, [id]);
    });
  }
}
