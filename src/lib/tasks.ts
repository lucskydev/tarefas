// Operações de escrita. Tudo grava no banco LOCAL; o PowerSync envia depois.
import { db } from "./powersync-db";
import type { TskTask } from "./schema";

export type Priority = "baixa" | "normal" | "alta";
export type Recurrence = "mensal" | "semestral" | "anual";

import { dueParts, localDateStr } from "./due";
const nowIso = () => new Date().toISOString();

export interface Place {
  lat: number;
  lon: number;
  label: string;
}

// Vários links ficam no mesmo campo, um por linha (tarefas antigas, com um link só, continuam válidas).
export const parseLinks = (v: string | null | undefined): string[] =>
  (v ?? "")
    .split(/\r?\n/)
    .map((x) => x.trim())
    .filter(Boolean);

// Várias localizações: JSON em `locations`; sem ele, usa a localização única antiga.
export function parsePlaces(t: {
  locations?: string | null;
  latitude: number | null;
  longitude: number | null;
  location_label: string | null;
}): Place[] {
  if (t.locations) {
    try {
      const a = JSON.parse(t.locations) as Place[];
      if (Array.isArray(a)) return a;
    } catch {
      /* cai para a localização única */
    }
  }
  return t.latitude !== null && t.longitude !== null
    ? [{ lat: t.latitude, lon: t.longitude, label: t.location_label ?? "" }]
    : [];
}

export type FolderKind = "tarefas" | "notas";

export async function createFolder(name: string, kind: FolderKind = "tarefas") {
  await db.execute(
    `INSERT INTO tsk_folders (id, name, kind, sort_order, created_at, updated_at) VALUES (?, ?, ?, 0, ?, ?)`,
    [crypto.randomUUID(), name.trim(), kind, nowIso(), nowIso()],
  );
}

export async function renameFolder(
  id: string,
  name: string,
  kind: FolderKind,
  icon: string | null = null,
) {
  if (!name.trim()) return;
  await db.execute(
    `UPDATE tsk_folders SET name = ?, kind = ?, icon = ?, updated_at = ? WHERE id = ?`,
    [name.trim(), kind, icon, nowIso(), id],
  );
}

// Exclusão lógica: a pasta e as tarefas dela ficam com deleted_at preenchido.
export async function deleteFolder(id: string) {
  const ts = nowIso();
  await db.writeTransaction(async (tx) => {
    await tx.execute(
      `UPDATE tsk_tasks SET deleted_at = ?, updated_at = ? WHERE folder_id = ? AND deleted_at IS NULL`,
      [ts, ts, id],
    );
    // Os anexos dessas tarefas vão para a lixeira junto (mesmo instante, para voltarem juntos).
    await tx.execute(
      `UPDATE tsk_attachments SET deleted_at = ?, updated_at = ?
        WHERE deleted_at IS NULL AND task_id IN (SELECT id FROM tsk_tasks WHERE folder_id = ? AND deleted_at = ?)`,
      [ts, ts, id, ts],
    );
    await tx.execute(
      `UPDATE tsk_folders SET deleted_at = ?, updated_at = ? WHERE id = ?`,
      [ts, ts, id],
    );
  });
}

export interface NewTask {
  title: string;
  description: string;
  folderId: string | null;
  priority: Priority;
  dueAt: string | null; // ISO UTC
  dueHasTime: boolean;
  recurrence: Recurrence | null;
  link: string;
  places?: Place[];
  isNote?: boolean;
  isEvent?: boolean;
  icon?: string | null;
}

export async function createTask(t: NewTask): Promise<string> {
  const ts = nowIso();
  const id = crypto.randomUUID();
  await db.execute(
    `INSERT INTO tsk_tasks
       (id, folder_id, title, description, priority, due_at, due_has_time, due_tz,
        recurrence, series_id, link, latitude, longitude, location_label, locations, is_note, is_event, icon, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [
      id,
      t.folderId,
      t.title.trim(),
      t.description.trim() || null,
      t.priority,
      t.dueAt,
      t.dueAt && t.dueHasTime ? 1 : 0,
      t.dueAt ? Intl.DateTimeFormat().resolvedOptions().timeZone : null,
      t.recurrence,
      t.recurrence ? id : null, // a série começa na própria tarefa
      t.link.trim() || null,
      t.places?.[0]?.lat ?? null,
      t.places?.[0]?.lon ?? null,
      t.places?.[0]?.label.trim() || null,
      t.places?.length ? JSON.stringify(t.places) : null,
      t.isNote ? 1 : 0,
      t.isEvent ? 1 : 0,
      t.isNote ? (t.icon ?? null) : null,
      ts,
      ts,
    ],
  );
  return id;
}

// Apagar = mandar para a lixeira: a tarefa e os anexos dela (mesmo instante, para voltarem juntos).
// Os arquivos só são apagados de vez em "Excluir definitivamente" (ver lib/trash.ts).
export async function deleteTask(id: string) {
  const ts = nowIso();
  await db.writeTransaction(async (tx) => {
    await tx.execute(
      `UPDATE tsk_tasks SET deleted_at = ?, updated_at = ? WHERE id = ?`,
      [ts, ts, id],
    );
    await tx.execute(
      `UPDATE tsk_attachments SET deleted_at = ?, updated_at = ? WHERE task_id = ? AND deleted_at IS NULL`,
      [ts, ts, id],
    );
  });
}

export async function setPriority(id: string, priority: Priority) {
  await db.execute(
    `UPDATE tsk_tasks SET priority = ?, updated_at = ? WHERE id = ?`,
    [priority, nowIso(), id],
  );
}

export async function reopenTask(id: string) {
  await db.execute(
    `UPDATE tsk_tasks SET completed_at = NULL, updated_at = ? WHERE id = ?`,
    [nowIso(), id],
  );
}

const MONTHS: Record<Recurrence, number> = {
  mensal: 1,
  semestral: 6,
  anual: 12,
};

// Soma meses preservando o dia quando possível (31 de jan + 1 mês = 28/29 de fev).
export function addMonths(
  iso: string,
  months: number,
  hasTime: number | null = 1,
): string {
  if (!hasTime) {
    // Data de calendário: calcula em UTC para não deslocar o dia.
    const u = new Date(iso);
    const day = u.getUTCDate();
    u.setUTCDate(1);
    u.setUTCMonth(u.getUTCMonth() + months);
    const lastDay = new Date(
      Date.UTC(u.getUTCFullYear(), u.getUTCMonth() + 1, 0),
    ).getUTCDate();
    u.setUTCDate(Math.min(day, lastDay));
    return u.toISOString();
  }
  const d = new Date(iso);
  const day = d.getDate();
  d.setDate(1);
  d.setMonth(d.getMonth() + months);
  const last = new Date(d.getFullYear(), d.getMonth() + 1, 0).getDate();
  d.setDate(Math.min(day, last));
  return d.toISOString();
}

// Concluir: registra a conclusão e, se for recorrente, cria a próxima ocorrência.
// A tarefa concluída permanece como linha (é o histórico usado nos relatórios).
export async function completeTask(task: TskTask) {
  const ts = nowIso();
  await db.writeTransaction(async (tx) => {
    await tx.execute(
      `UPDATE tsk_tasks SET completed_at = ?, updated_at = ? WHERE id = ?`,
      [ts, ts, task.id],
    );

    const rec = task.recurrence as Recurrence | null;
    if (rec) {
      const base = task.due_at ?? ts;
      const next = addMonths(base, MONTHS[rec], task.due_has_time);
      await tx.execute(
        `INSERT INTO tsk_tasks
           (id, folder_id, title, description, priority, due_at, due_has_time, due_tz,
            recurrence, series_id, link, latitude, longitude, location_label, locations, is_note, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          crypto.randomUUID(),
          task.folder_id,
          task.title,
          task.description,
          task.priority,
          next,
          task.due_has_time ?? 0,
          task.due_tz,
          rec,
          task.series_id ?? task.id,
          task.link,
          task.latitude,
          task.longitude,
          task.location_label,
          task.locations,
          task.is_note ?? 0,
          ts,
          ts,
        ],
      );
    }
  });
}

// ---------- Edição ----------

export interface TaskEdit {
  title: string;
  description: string;
  folderId: string | null;
  priority: Priority;
  dueAt: string | null; // ISO UTC
  dueHasTime: boolean;
  recurrence: Recurrence | null;
  link: string;
  places: Place[];
  isNote: boolean;
  isEvent: boolean;
  icon: string | null;
}

export async function updateTask(task: TskTask, e: TaskEdit) {
  // Ao tornar a tarefa recorrente, ela passa a ser a origem da própria série.
  const seriesId = e.recurrence ? (task.series_id ?? task.id) : task.series_id;
  await db.execute(
    `UPDATE tsk_tasks
        SET title = ?, description = ?, folder_id = ?, priority = ?, due_at = ?,
            due_has_time = ?, due_tz = ?, recurrence = ?, series_id = ?, link = ?,
            latitude = ?, longitude = ?, location_label = ?, locations = ?, is_note = ?, is_event = ?, icon = ?, updated_at = ?
      WHERE id = ?`,
    [
      e.title.trim(),
      e.description.trim() || null,
      e.folderId,
      e.priority,
      e.dueAt,
      e.dueAt && e.dueHasTime ? 1 : 0,
      e.dueAt ? Intl.DateTimeFormat().resolvedOptions().timeZone : null,
      e.recurrence,
      seriesId,
      e.link.trim() || null,
      e.places[0]?.lat ?? null,
      e.places[0]?.lon ?? null,
      e.places[0]?.label.trim() || null,
      e.places.length ? JSON.stringify(e.places) : null,
      e.isNote ? 1 : 0,
      e.isEvent ? 1 : 0,
      e.isNote ? e.icon : null,
      nowIso(),
      task.id,
    ],
  );
  if (e.isEvent) await rollRecurringEvents();
}

// Prazo guardado -> partes para preencher o campo de data e o de hora.
// Sem hora: data de calendário (partes UTC). Com hora: instante real, no fuso do aparelho.
export function isoToLocalParts(
  iso: string | null,
  hasTime: number | null = 1,
): { date: string; time: string } {
  if (!iso) return { date: "", time: "09:00" };
  const { y, m, d, hh, mm } = dueParts(iso, hasTime);
  const p = (n: number) => String(n).padStart(2, "0");
  return { date: `${y}-${p(m + 1)}-${p(d)}`, time: `${p(hh)}:${p(mm)}` };
}

// Monta o prazo a guardar. Sem hora: meia-noite UTC da data escolhida (não muda com o fuso).
export function buildDueIso(date: string, time: string | null): string {
  return time
    ? new Date(`${date}T${time}`).toISOString()
    : `${date}T00:00:00.000Z`;
}

// Eventos recorrentes (aniversários, feriados): quando a data já passou, avança para a próxima ocorrência.
export async function rollRecurringEvents() {
  const rows = await db.getAll<TskTask>(
    `SELECT * FROM tsk_tasks WHERE is_event = 1 AND deleted_at IS NULL AND due_at IS NOT NULL`,
  );
  const today = localDateStr();
  for (const r of rows) {
    const dayOf = (iso: string) => {
      const p = dueParts(iso, r.due_has_time);
      return `${p.y}-${String(p.m + 1).padStart(2, "0")}-${String(p.d).padStart(2, "0")}`;
    };
    const past = dayOf(r.due_at!) < today;
    const step = r.recurrence ? MONTHS[r.recurrence as Recurrence] : 0;
    if (past && step) {
      // Recorrente: avança para a próxima ocorrência.
      let next = r.due_at!;
      for (let k = 1; k < 1200 && dayOf(next) < today; k++)
        next = addMonths(r.due_at!, k * step, r.due_has_time);
      await db.execute(
        `UPDATE tsk_tasks SET due_at = ?, completed_at = NULL, updated_at = ? WHERE id = ?`,
        [next, nowIso(), r.id],
      );
    } else if (past && !r.completed_at) {
      // Evento de dia anterior: vira "concluído" (aparece só em Concluídas), com a data do próprio evento.
      const done = r.due_has_time
        ? r.due_at!
        : `${r.due_at!.slice(0, 10)}T23:59:00.000Z`;
      await db.execute(
        `UPDATE tsk_tasks SET completed_at = ?, updated_at = ? WHERE id = ?`,
        [done, nowIso(), r.id],
      );
    } else if (!past && r.completed_at) {
      // Data movida para hoje/futuro: volta às listas.
      await db.execute(
        `UPDATE tsk_tasks SET completed_at = NULL, updated_at = ? WHERE id = ?`,
        [nowIso(), r.id],
      );
    }
  }
}
