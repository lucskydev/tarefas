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
        recurrence, series_id, recur_day, link, latitude, longitude, location_label, locations, is_note, is_event, icon, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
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
      t.recurrence && t.dueAt
        ? dueParts(t.dueAt, t.dueHasTime ? 1 : 0).d
        : null,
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
  if (t.isEvent) await rollRecurringEvents(); // evento criado já com data passada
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

// Id da próxima ocorrência, sempre o mesmo para a mesma tarefa: concluir duas vezes (ou em dois
// aparelhos sem internet) não cria duplicata.
async function nextOccurrenceId(taskId: string): Promise<string> {
  const h = new Uint8Array(
    await crypto.subtle.digest(
      "SHA-256",
      new TextEncoder().encode(`tsk-proxima:${taskId}`),
    ),
  );
  h[6] = (h[6] & 0x0f) | 0x80; // UUID versão 8 (livre)
  h[8] = (h[8] & 0x3f) | 0x80;
  const x = [...h.slice(0, 16)]
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
  return `${x.slice(0, 8)}-${x.slice(8, 12)}-${x.slice(12, 16)}-${x.slice(16, 20)}-${x.slice(20)}`;
}

// Reabrir: se a conclusão tinha criado a próxima ocorrência e ela continua intocada, ela é desfeita junto.
// Se você já a editou, anexou algo ou concluiu, ela fica como está.
export async function reopenTask(id: string) {
  const nextId = await nextOccurrenceId(id);
  await db.writeTransaction(async (tx) => {
    const t = await tx.getOptional<TskTask & { id: string }>(
      `SELECT * FROM tsk_tasks WHERE id = ?`,
      [id],
    );
    if (!t?.completed_at) return;
    if (t.recurrence && !t.is_event) {
      // Ocorrências criadas antes do id fixo: reconhecidas pelo mesmo instante da conclusão.
      const n = await tx.getOptional<TskTask & { id: string }>(
        `SELECT * FROM tsk_tasks
          WHERE id = ? OR (id <> ? AND series_id = ? AND substr(replace(created_at, ' ', 'T'), 1, 19) = substr(replace(?, ' ', 'T'), 1, 19))
          ORDER BY (id = ?) DESC LIMIT 1`,
        [nextId, id, t.series_id ?? id, t.completed_at, nextId],
      );
      const same = (k: keyof TskTask) => (n?.[k] ?? null) === (t[k] ?? null);
      if (
        n &&
        !n.completed_at &&
        !n.deleted_at &&
        sameInstant(n.due_at, nextDue(t, t.completed_at)) &&
        (
          [
            "title",
            "description",
            "priority",
            "folder_id",
            "link",
            "locations",
            "recurrence",
          ] as const
        ).every(same) &&
        !(await tx.getOptional(
          `SELECT id FROM tsk_attachments WHERE task_id = ? LIMIT 1`,
          [n.id],
        ))
      )
        await tx.execute(`DELETE FROM tsk_tasks WHERE id = ?`, [n.id]);
    }
    await tx.execute(
      `UPDATE tsk_tasks SET completed_at = NULL, updated_at = ? WHERE id = ?`,
      [nowIso(), id],
    );
  });
}

const sameInstant = (a: string | null, b: string | null) =>
  a === b || (!!a && !!b && Date.parse(a) === Date.parse(b));

// Prazo da próxima ocorrência. Sem prazo, conta a partir do dia da conclusão.
function nextDue(t: TskTask, completedAt: string): string {
  const step = MONTHS[t.recurrence as Recurrence];
  if (t.due_at) return addMonths(t.due_at, step, t.due_has_time, t.recur_day);
  const p = dueParts(completedAt, 1);
  return addMonths(new Date(Date.UTC(p.y, p.m, p.d)).toISOString(), step, 0);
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
  anchorDay: number | null = null, // dia escolhido originalmente: 31 -> 28/02 -> 31/03
): string {
  if (!hasTime) {
    // Data de calendário: calcula em UTC para não deslocar o dia.
    const u = new Date(iso);
    const day = anchorDay ?? u.getUTCDate();
    u.setUTCDate(1);
    u.setUTCMonth(u.getUTCMonth() + months);
    const lastDay = new Date(
      Date.UTC(u.getUTCFullYear(), u.getUTCMonth() + 1, 0),
    ).getUTCDate();
    u.setUTCDate(Math.min(day, lastDay));
    return u.toISOString();
  }
  const d = new Date(iso);
  const day = anchorDay ?? d.getDate();
  d.setDate(1);
  d.setMonth(d.getMonth() + months);
  const last = new Date(d.getFullYear(), d.getMonth() + 1, 0).getDate();
  d.setDate(Math.min(day, last));
  return d.toISOString();
}

// Concluir: registra a conclusão e, se for recorrente, cria a próxima ocorrência.
// A tarefa concluída permanece como linha (é o histórico usado nos relatórios).
export async function completeTask({ id }: { id: string }) {
  const nextId = await nextOccurrenceId(id);
  await db.writeTransaction(async (tx) => {
    // Lê a linha atual: um segundo clique (ou uma tela desatualizada) não conclui de novo.
    const task = await tx.getOptional<TskTask & { id: string }>(
      `SELECT * FROM tsk_tasks WHERE id = ?`,
      [id],
    );
    if (!task || task.completed_at || task.deleted_at) return;
    const ts = nowIso();
    await tx.execute(
      `UPDATE tsk_tasks SET completed_at = ?, updated_at = ? WHERE id = ?`,
      [ts, ts, id],
    );
    if (!task.recurrence) return;
    const existing = await tx.getOptional<{ deleted_at: string | null }>(
      `SELECT deleted_at FROM tsk_tasks WHERE id = ?`,
      [nextId],
    );
    if (existing) {
      // A próxima já existe; se estava na lixeira, volta.
      if (existing.deleted_at)
        await tx.execute(
          `UPDATE tsk_tasks SET deleted_at = NULL, updated_at = ? WHERE id = ?`,
          [ts, nextId],
        );
      return;
    }
    const next = nextDue(task, ts);
    await tx.execute(
      `INSERT INTO tsk_tasks
         (id, folder_id, title, description, priority, due_at, due_has_time, due_tz,
          recurrence, series_id, recur_day, link, latitude, longitude, location_label, locations, is_note, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        nextId,
        task.folder_id,
        task.title,
        task.description,
        task.priority,
        next,
        task.due_has_time ?? 0,
        task.due_tz,
        task.recurrence,
        task.series_id ?? id,
        task.recur_day ?? dueParts(task.due_at ?? next, task.due_has_time).d,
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
  // O dia original só muda quando você muda a data (salvar em 28/02 não esquece o dia 31).
  const sameDue =
    sameInstant(task.due_at, e.dueAt) &&
    !!task.due_has_time === (!!e.dueAt && e.dueHasTime);
  const recurDay =
    e.recurrence && e.dueAt
      ? sameDue && task.recurrence && task.recur_day
        ? task.recur_day
        : dueParts(e.dueAt, e.dueHasTime ? 1 : 0).d
      : null;
  await db.execute(
    `UPDATE tsk_tasks
        SET title = ?, description = ?, folder_id = ?, priority = ?, due_at = ?,
            due_has_time = ?, due_tz = ?, recurrence = ?, series_id = ?, recur_day = ?, link = ?,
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
      recurDay,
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
        next = addMonths(r.due_at!, k * step, r.due_has_time, r.recur_day);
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
