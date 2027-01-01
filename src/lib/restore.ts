// Restaurar a partir de um backup (.zip gerado por src/lib/backup.ts).
// Modo "mesclar" (nunca apaga nada do que existe agora):
//   - item que não existe na conta           -> é recriado
//   - item que está na lixeira (apagado)     -> volta da lixeira
//   - item que já existe e está ativo        -> fica como está (a versão atual vale)
// Itens que já estavam apagados no momento do backup não são restaurados.
import { unzipSync } from "fflate";
import { db } from "./powersync-db";
import { storeRestoredFile } from "./files";

type Row = Record<string, unknown> & { id: string };

interface BackupJson {
  app?: string;
  pastas?: Row[];
  tarefas?: Row[];
  anexos?: (Row & { arquivo_no_backup?: string | null })[];
}

const FOLDER_COLS = [
  "parent_id",
  "name",
  "kind",
  "color",
  "icon",
  "sort_order",
  "created_at",
  "updated_at",
];
const TASK_COLS = [
  "folder_id",
  "title",
  "description",
  "priority",
  "due_at",
  "due_has_time",
  "is_note",
  "is_event",
  "icon",
  "due_tz",
  "completed_at",
  "recurrence",
  "series_id",
  "recur_day",
  "link",
  "latitude",
  "longitude",
  "location_label",
  "locations",
  "created_at",
  "updated_at",
];
const ATT_COLS = [
  "task_id",
  "kind",
  "storage_path",
  "file_name",
  "mime_type",
  "size_bytes",
  "duration_seconds",
  "created_at",
  "updated_at",
];

export interface RestorePlan {
  folders: { add: Row[]; undelete: Row[]; keep: number };
  tasks: { add: Row[]; undelete: Row[]; keep: number; notes: number };
  attachments: { add: Row[]; undelete: Row[]; keep: number; noFile: number };
}

export interface LoadedBackup {
  zip: Uint8Array;
  json: BackupJson;
  plan: RestorePlan;
}

const val = (v: unknown) => (v === undefined ? null : v);

async function localState(table: string): Promise<Map<string, boolean>> {
  const rows = await db.getAll<{ id: string; deleted_at: string | null }>(
    `SELECT id, deleted_at FROM ${table}`,
  );
  return new Map(rows.map((r) => [r.id, !!r.deleted_at]));
}

export async function loadBackup(file: File): Promise<LoadedBackup> {
  const zip = new Uint8Array(await file.arrayBuffer());
  let json: BackupJson;
  try {
    const files = unzipSync(zip, { filter: (f) => f.name === "backup.json" });
    const raw = files["backup.json"];
    if (!raw) throw new Error("sem backup.json");
    json = JSON.parse(new TextDecoder().decode(raw));
  } catch {
    throw new Error(
      "Este arquivo não parece ser um backup do app (backup.json não encontrado).",
    );
  }
  if (
    json.app !== "Tarefas" ||
    !Array.isArray(json.tarefas) ||
    !Array.isArray(json.pastas) ||
    !Array.isArray(json.anexos)
  ) {
    throw new Error("O backup está em um formato não reconhecido.");
  }

  const [lf, lt, la] = await Promise.all([
    localState("tsk_folders"),
    localState("tsk_tasks"),
    localState("tsk_attachments"),
  ]);
  const inZip = new Set<string>();
  // Só precisamos saber quais caminhos existem no zip, sem descompactar.
  unzipSync(zip, { filter: (f) => (inZip.add(f.name), false) });

  const split = (
    rows: Row[],
    local: Map<string, boolean>,
    wanted: (r: Row) => boolean,
  ) => {
    const add: Row[] = [];
    const undelete: Row[] = [];
    let keep = 0;
    for (const r of rows) {
      if (!wanted(r)) continue;
      if (!local.has(r.id)) add.push(r);
      else if (local.get(r.id)) undelete.push(r);
      else keep++;
    }
    return { add, undelete, keep };
  };

  // Pastas: as ausentes entram mesmo se estavam apagadas (tarefas podem apontar para elas); só voltam da lixeira as ativas.
  const fAdd = (json.pastas ?? []).filter((r) => !lf.has(r.id));
  const fUndel = (json.pastas ?? []).filter(
    (r) => lf.get(r.id) === true && !r.deleted_at,
  );
  const fKeep = (json.pastas ?? []).filter(
    (r) => lf.get(r.id) === false,
  ).length;

  const tasks = split(json.tarefas!, lt, (r) => !r.deleted_at);
  const taskOk = new Set([...lt.keys(), ...tasks.add.map((r) => r.id)]);
  const attAll = (json.anexos ?? []).filter(
    (a) => !a.deleted_at && taskOk.has(String(a.task_id)),
  );
  const withFile = attAll.filter(
    (a) => !!a.arquivo_no_backup && inZip.has(a.arquivo_no_backup),
  );
  const attSplit = split(withFile, la, () => true);

  return {
    zip,
    json,
    plan: {
      folders: { add: fAdd, undelete: fUndel, keep: fKeep },
      tasks: { ...tasks, notes: tasks.add.filter((r) => r.is_note).length },
      attachments: { ...attSplit, noFile: attAll.length - withFile.length },
    },
  };
}

export function describePlan(p: RestorePlan): string {
  const nTasksAdd = p.tasks.add.filter((r) => !r.is_note).length;
  const lines = [
    `Tarefas a recriar: ${nTasksAdd}`,
    `Notas a recriar: ${p.tasks.notes}`,
    `Itens que voltam da lixeira: ${p.tasks.undelete.length + p.folders.undelete.length + p.attachments.undelete.length}`,
    `Pastas a recriar: ${p.folders.add.length}`,
    `Anexos a recriar: ${p.attachments.add.length}`,
    `Já existentes (mantidos como estão): ${p.tasks.keep + p.folders.keep + p.attachments.keep}`,
  ];
  if (p.attachments.noFile)
    lines.push(
      `Anexos sem arquivo no backup (ignorados): ${p.attachments.noFile}`,
    );
  return lines.join("\n");
}

export function planIsEmpty(p: RestorePlan): boolean {
  return (
    !p.folders.add.length &&
    !p.folders.undelete.length &&
    !p.tasks.add.length &&
    !p.tasks.undelete.length &&
    !p.attachments.add.length &&
    !p.attachments.undelete.length
  );
}

async function insert(table: string, cols: string[], r: Row) {
  await db.execute(
    `INSERT INTO ${table} (id, ${cols.join(", ")}, deleted_at) VALUES (?, ${cols.map(() => "?").join(", ")}, NULL)`,
    [r.id, ...cols.map((c) => val(r[c]))],
  );
}

async function revive(table: string, cols: string[], r: Row) {
  await db.execute(
    `UPDATE ${table} SET ${cols.map((c) => `${c} = ?`).join(", ")}, deleted_at = NULL WHERE id = ?`,
    [...cols.map((c) => val(r[c])), r.id],
  );
}

// Pastas-pai antes das filhas.
function parentsFirst(rows: Row[]): Row[] {
  const ids = new Set(rows.map((r) => r.id));
  const out: Row[] = [];
  const seen = new Set<string>();
  const visit = (r: Row) => {
    if (seen.has(r.id)) return;
    seen.add(r.id);
    const parent = rows.find((x) => x.id === r.parent_id);
    if (parent && ids.has(parent.id)) visit(parent);
    out.push(r);
  };
  rows.forEach(visit);
  return out;
}

export interface RestoreProgress {
  step: string;
  done: number;
  total: number;
}

export async function applyRestore(
  b: LoadedBackup,
  onProgress: (p: RestoreProgress) => void,
): Promise<{ failedFiles: string[] }> {
  const { plan } = b;
  const folderIds = new Set(
    (await db.getAll<{ id: string }>(`SELECT id FROM tsk_folders`)).map(
      (r) => r.id,
    ),
  );
  const failedFiles: string[] = [];

  onProgress({ step: "Restaurando pastas…", done: 0, total: 0 });
  // Backups antigos não têm o tipo da pasta: assume 'tarefas'.
  [...plan.folders.add, ...plan.folders.undelete].forEach((r) => {
    r.kind = r.kind ?? "tarefas";
  });
  const foldersToAdd = parentsFirst(plan.folders.add);
  await db.writeTransaction(async (tx) => {
    for (const r of foldersToAdd) {
      if (
        r.parent_id &&
        !folderIds.has(String(r.parent_id)) &&
        !foldersToAdd.some((x) => x.id === r.parent_id)
      )
        r.parent_id = null;
      await tx.execute(
        `INSERT INTO tsk_folders (id, ${FOLDER_COLS.join(", ")}, deleted_at) VALUES (?, ${FOLDER_COLS.map(() => "?").join(", ")}, ?)`,
        [r.id, ...FOLDER_COLS.map((c) => val(r[c])), val(r.deleted_at)],
      );
      folderIds.add(r.id);
    }
    for (const r of plan.folders.undelete) {
      await tx.execute(
        `UPDATE tsk_folders SET ${FOLDER_COLS.map((c) => `${c} = ?`).join(", ")}, deleted_at = NULL WHERE id = ?`,
        [...FOLDER_COLS.map((c) => val(r[c])), r.id],
      );
    }
  });

  onProgress({ step: "Restaurando tarefas e notas…", done: 0, total: 0 });
  const fixFolder = (r: Row) => {
    if (r.folder_id && !folderIds.has(String(r.folder_id))) r.folder_id = null;
    return r;
  };
  await db.writeTransaction(async (tx) => {
    for (const r of plan.tasks.add) {
      fixFolder(r);
      await tx.execute(
        `INSERT INTO tsk_tasks (id, ${TASK_COLS.join(", ")}, deleted_at) VALUES (?, ${TASK_COLS.map(() => "?").join(", ")}, NULL)`,
        [r.id, ...TASK_COLS.map((c) => val(r[c]))],
      );
    }
    for (const r of plan.tasks.undelete) {
      fixFolder(r);
      await tx.execute(
        `UPDATE tsk_tasks SET ${TASK_COLS.map((c) => `${c} = ?`).join(", ")}, deleted_at = NULL WHERE id = ?`,
        [...TASK_COLS.map((c) => val(r[c])), r.id],
      );
    }
  });

  const atts = [
    ...plan.attachments.add.map((r) => ({ r, isNew: true })),
    ...plan.attachments.undelete.map((r) => ({ r, isNew: false })),
  ];
  let i = 0;
  for (const { r, isNew } of atts) {
    onProgress({ step: "Restaurando anexos…", done: i++, total: atts.length });
    const entry = String(
      (r as Row & { arquivo_no_backup?: string }).arquivo_no_backup,
    );
    try {
      const data = unzipSync(b.zip, { filter: (f) => f.name === entry })[entry];
      if (!data) throw new Error("arquivo não encontrado no zip");
      const mime = String(r.mime_type ?? "application/octet-stream");
      const path = await storeRestoredFile(
        String(r.task_id),
        r.id,
        mime,
        new Blob([data as BlobPart], { type: mime }),
      );
      const row = { ...r, storage_path: path };
      if (isNew) await insert("tsk_attachments", ATT_COLS, row);
      else await revive("tsk_attachments", ATT_COLS, row);
    } catch (e) {
      failedFiles.push(`${r.file_name ?? r.id}: ${(e as Error).message}`);
    }
  }
  return { failedFiles };
}
