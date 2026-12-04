// Backup completo: gera um .zip com todos os dados e anexos, montado no próprio navegador.
//   backup.json  -> tudo (pastas, tarefas, notas, anexos, localizações), para restaurar/processar depois
//   index.html   -> versão para ler com um duplo clique (com links para os arquivos)
//   anexos/...   -> fotos, PDFs e recados de voz originais
import { Zip, ZipPassThrough, ZipDeflate, strToU8 } from "fflate";
import { db } from "./powersync-db";
import { getAttachmentBlob } from "./files";
import { mapsUrl } from "./files-utils";
import { parseLinks, parsePlaces } from "./tasks";
import type { TskAttachment, TskFolder, TskTask } from "./schema";

type Folder = TskFolder & { id: string };
type Task = TskTask & { id: string };
type Att = TskAttachment & { id: string };

export interface BackupProgress {
  step: string;
  done: number;
  total: number;
}

export interface BackupResult {
  blob: Blob;
  fileName: string;
  tasks: number;
  notes: number;
  attachments: number;
  failed: string[];
}

const esc = (v: unknown) =>
  String(v ?? "").replace(
    /[&<>"']/g,
    (c) =>
      ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[
        c
      ]!,
  );

// Nome seguro para arquivo/pasta dentro do zip.
function safe(
  name: string | null | undefined,
  fallback: string,
  max = 60,
): string {
  const n = (name ?? "")
    .normalize("NFC")
    .replace(/[\\/:*?"<>|\u0000-\u001f]/g, "_")
    .replace(/\s+/g, " ")
    .trim()
    .replace(/^\.+/, "")
    .slice(0, max)
    .trim();
  return n || fallback;
}

const fmtDate = (iso: string | null, withTime = false) =>
  !iso
    ? ""
    : new Date(iso).toLocaleString(
        "pt-BR",
        withTime
          ? { dateStyle: "short", timeStyle: "short" }
          : { dateStyle: "short" },
      );

export async function createBackup(
  onProgress: (p: BackupProgress) => void,
): Promise<BackupResult> {
  onProgress({ step: "Lendo tarefas…", done: 0, total: 0 });
  const folders = await db.getAll<Folder>(
    `SELECT * FROM tsk_folders ORDER BY (coalesce(kind, 'tarefas') = 'notas'), sort_order, lower(name)`,
  );
  const tasks = await db.getAll<Task>(
    `SELECT * FROM tsk_tasks ORDER BY created_at`,
  );
  const atts = await db.getAll<Att>(
    `SELECT * FROM tsk_attachments ORDER BY created_at`,
  );

  const folderName = new Map(folders.map((f) => [f.id, f.name ?? "Pasta"]));
  const taskById = new Map(tasks.map((t) => [t.id, t]));

  // Só anexos não apagados e de tarefas não apagadas viram arquivos.
  const liveAtts = atts.filter(
    (a) =>
      !a.deleted_at &&
      taskById.get(a.task_id ?? "") &&
      !taskById.get(a.task_id ?? "")!.deleted_at,
  );

  // Caminho de cada anexo dentro do zip: anexos/<pasta>/<tarefa>/<id curto>-<nome>
  const zipPath = new Map<string, string>();
  for (const a of liveAtts) {
    const t = taskById.get(a.task_id!)!;
    const folder = safe(
      t.folder_id ? folderName.get(t.folder_id) : "Sem pasta",
      "Sem pasta",
    );
    const ext = (a.file_name ?? "").match(/\.[A-Za-z0-9]{1,5}$/)?.[0] ?? "";
    const base = safe(
      (a.file_name ?? "").replace(/\.[A-Za-z0-9]{1,5}$/, ""),
      a.kind ?? "anexo",
      50,
    );
    zipPath.set(
      a.id,
      `anexos/${folder}/${safe(t.title, "tarefa", 40)}-${t.id.slice(0, 6)}/${a.id.slice(0, 6)}-${base}${ext}`,
    );
  }

  const chunks: BlobPart[] = [];
  let zipError: Error | null = null;
  const zip = new Zip((err, chunk) => {
    if (err) zipError = err;
    else chunks.push(chunk as BlobPart);
  });
  const addText = (name: string, text: string) => {
    const f = new ZipDeflate(name, { level: 6 });
    zip.add(f);
    f.push(strToU8(text), true);
  };

  // 1) Arquivos anexos (já comprimidos: sem recompressão)
  const failed: string[] = [];
  let ok = 0;
  let i = 0;
  for (const a of liveAtts) {
    onProgress({ step: "Baixando anexos…", done: i, total: liveAtts.length });
    i++;
    try {
      const blob = await getAttachmentBlob(a);
      const f = new ZipPassThrough(zipPath.get(a.id)!);
      zip.add(f);
      f.push(new Uint8Array(await blob.arrayBuffer()), true);
      ok++;
    } catch (e) {
      zipPath.delete(a.id);
      failed.push(
        `${a.file_name ?? a.id} (${taskById.get(a.task_id!)?.title ?? "?"}): ${(e as Error).message}`,
      );
    }
  }

  // 2) Dados completos em JSON
  onProgress({
    step: "Montando o arquivo…",
    done: liveAtts.length,
    total: liveAtts.length,
  });
  const json = {
    app: "Tarefas",
    gerado_em: new Date().toISOString(),
    observacao:
      "Registros com deleted_at preenchido estão na lixeira (apagados no app). Arquivos dos anexos ficam na pasta anexos/.",
    pastas: folders,
    tarefas: tasks, // inclui notas (is_note = 1)
    anexos: atts.map((a) => ({
      ...a,
      arquivo_no_backup: zipPath.get(a.id) ?? null,
    })),
    anexos_com_erro: failed,
  };
  addText("backup.json", JSON.stringify(json, null, 2));

  // 3) Versão legível
  addText("index.html", buildHtml(folders, tasks, atts, zipPath, failed));

  zip.end();
  if (zipError) throw zipError;

  const live = tasks.filter((t) => !t.deleted_at);
  const stamp = new Date();
  const p = (n: number) => String(n).padStart(2, "0");
  return {
    blob: new Blob(chunks, { type: "application/zip" }),
    fileName: `backup-tarefas-${stamp.getFullYear()}-${p(stamp.getMonth() + 1)}-${p(stamp.getDate())}-${p(stamp.getHours())}${p(stamp.getMinutes())}.zip`,
    tasks: live.filter((t) => !t.is_note).length,
    notes: live.filter((t) => t.is_note).length,
    attachments: ok,
    failed,
  };
}

function buildHtml(
  folders: Folder[],
  tasks: Task[],
  atts: Att[],
  zipPath: Map<string, string>,
  failed: string[],
): string {
  const live = tasks.filter((t) => !t.deleted_at);
  const sections: { title: string; items: Task[] }[] = [
    ...folders
      .filter((f) => !f.deleted_at)
      .map((f) => ({
        title: f.name ?? "Pasta",
        items: live.filter((t) => t.folder_id === f.id),
      })),
    {
      title: "Sem pasta",
      items: live.filter(
        (t) =>
          !t.folder_id ||
          !folders.some((f) => f.id === t.folder_id && !f.deleted_at),
      ),
    },
  ].filter((s) => s.items.length);

  const card = (t: Task) => {
    const meta: string[] = [];
    if (t.completed_at) meta.push(`✔ concluída em ${fmtDate(t.completed_at)}`);
    if (t.due_at)
      meta.push(
        `⏰ ${t.due_has_time ? fmtDate(t.due_at, true) : new Date(t.due_at).toLocaleDateString("pt-BR", { timeZone: "UTC" })}`,
      );
    if (!t.is_note) meta.push(`prioridade ${esc(t.priority ?? "normal")}`);
    if (t.recurrence) meta.push(`🔁 ${esc(t.recurrence)}`);
    const lines: string[] = [];
    if (t.description)
      lines.push(`<div class="desc">${esc(t.description)}</div>`);
    for (const l of parseLinks(t.link))
      lines.push(`<div>🔗 <a href="${esc(l)}">${esc(l)}</a></div>`);
    for (const pl of parsePlaces(t))
      lines.push(
        `<div>📍 <a href="${esc(mapsUrl(pl.lat, pl.lon))}">${esc(pl.label || `${pl.lat}, ${pl.lon}`)}</a> (${pl.lat}, ${pl.lon})</div>`,
      );
    const files = atts.filter((a) => a.task_id === t.id && !a.deleted_at);
    for (const a of files) {
      const path = zipPath.get(a.id);
      const label = esc(a.file_name ?? a.kind ?? "anexo");
      if (!path)
        lines.push(
          `<div>📎 ${label} <em>(não foi possível incluir no backup)</em></div>`,
        );
      else if (a.kind === "foto")
        lines.push(
          `<div>📎 <a href="${esc(path)}">${label}</a><br><img src="${esc(path)}" alt="${label}"></div>`,
        );
      else if (a.kind === "audio")
        lines.push(
          `<div>🎙 ${label}<br><audio controls src="${esc(path)}"></audio></div>`,
        );
      else lines.push(`<div>📎 <a href="${esc(path)}">${label}</a></div>`);
    }
    return `<article class="${t.completed_at ? "done" : ""}"><h3>${t.is_note ? "📝 " : ""}${esc(t.title)}</h3><p class="meta">${meta.join(" · ")}</p>${lines.join("")}</article>`;
  };

  const nTasks = live.filter((t) => !t.is_note).length;
  const nNotes = live.length - nTasks;
  return `<!doctype html><html lang="pt-BR"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>Backup — Tarefas</title>
<style>body{font:15px/1.5 system-ui,sans-serif;max-width:860px;margin:24px auto;padding:0 16px;color:#1c2330}h1{font-size:1.4rem}h2{margin-top:32px;border-bottom:2px solid #e4e7ec;padding-bottom:4px}article{border:1px solid #e4e7ec;border-radius:10px;padding:10px 14px;margin:10px 0}article.done h3{text-decoration:line-through;color:#667085}h3{margin:0}.meta{color:#667085;font-size:.85rem;margin:2px 0 6px}.desc{white-space:pre-wrap}img{max-width:100%;max-height:360px;border-radius:8px;margin-top:6px}audio{width:100%}.err{color:#b42318}</style></head><body>
<h1>Backup — Tarefas</h1>
<p>Gerado em ${esc(new Date().toLocaleString("pt-BR"))} · ${nTasks} tarefa(s), ${nNotes} nota(s). Os dados completos estão em <code>backup.json</code>.</p>
${failed.length ? `<p class="err">Anexos que não puderam ser incluídos:</p><ul>${failed.map((f) => `<li>${esc(f)}</li>`).join("")}</ul>` : ""}
${sections.map((s) => `<h2>${esc(s.title)}</h2>${s.items.map(card).join("")}`).join("\n")}
</body></html>`;
}

export function downloadBackup(r: BackupResult) {
  const url = URL.createObjectURL(r.blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = r.fileName;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
}
