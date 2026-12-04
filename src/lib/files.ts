// Anexos offline-first.
//
// Fluxo: o arquivo é guardado NO NAVEGADOR (IndexedDB) e o registro entra na tabela
// tsk_attachments (que o PowerSync sincroniza). Um enviador em segundo plano sobe os arquivos
// pendentes para o Storage quando houver internet, e tenta de novo se a conexão cair.
// Ao abrir um anexo de outro dispositivo, ele é baixado uma vez e fica em cache local.

import { connector, db } from "./powersync-db";
import type { TskAttachment } from "./schema";
import {
  BUCKET,
  MAX_BYTES,
  MAX_IMAGE_SIDE,
  baseMime,
  kindFromMime,
  isArchive,
  scaleDown,
  storagePath,
  formatBytes,
} from "./files-utils";

interface LocalFile {
  id: string; // = id do anexo
  path: string;
  mime: string;
  blob: Blob;
  uploaded: boolean;
  error?: string;
}

const DB_NAME = "tarefas-files";
const STORE = "blobs";

function openIdb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, 1);
    req.onupgradeneeded = () =>
      req.result.createObjectStore(STORE, { keyPath: "id" });
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

async function tx<T>(
  mode: IDBTransactionMode,
  fn: (s: IDBObjectStore) => IDBRequest<T>,
): Promise<T> {
  const idb = await openIdb();
  try {
    return await new Promise<T>((resolve, reject) => {
      const req = fn(idb.transaction(STORE, mode).objectStore(STORE));
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
  } finally {
    idb.close();
  }
}

const putLocal = (f: LocalFile) => tx("readwrite", (s) => s.put(f));
const getLocal = (id: string) =>
  tx<LocalFile | undefined>("readonly", (s) => s.get(id));
const delLocal = (id: string) => tx("readwrite", (s) => s.delete(id));
const allLocal = () => tx<LocalFile[]>("readonly", (s) => s.getAll());

// ---------- Observadores (para a interface mostrar "pendente de envio") ----------
type Listener = () => void;
const listeners = new Set<Listener>();
const notify = () => listeners.forEach((l) => l());
export function onFilesChange(l: Listener): () => void {
  listeners.add(l);
  return () => listeners.delete(l);
}

export async function pendingFileIds(): Promise<Set<string>> {
  return new Set(
    (await allLocal()).filter((f) => !f.uploaded).map((f) => f.id),
  );
}

export async function clearLocalFiles() {
  const idb = await openIdb();
  try {
    await new Promise<void>((resolve, reject) => {
      const r = idb.transaction(STORE, "readwrite").objectStore(STORE).clear();
      r.onsuccess = () => resolve();
      r.onerror = () => reject(r.error);
    });
  } finally {
    idb.close();
  }
  notify();
}

async function currentUserId(): Promise<string> {
  const { data } = await connector.client.auth.getSession(); // funciona offline (sessão local)
  const id = data.session?.user.id;
  if (!id) throw new Error("Sessão não encontrada. Entre novamente.");
  return id;
}

// ---------- Compressão de imagem ----------
async function toDecodable(file: Blob): Promise<Blob> {
  // HEIC/HEIF (fotos do iPhone e de alguns Androids): a maioria dos navegadores não exibe, então converte para JPEG.
  if (/^image\/hei[cf]$/i.test(baseMime(file.type))) {
    try {
      const { default: heic2any } = await import("heic2any");
      const out = await heic2any({
        blob: file,
        toType: "image/jpeg",
        quality: 0.85,
      });
      return Array.isArray(out) ? out[0] : out;
    } catch {
      return file;
    }
  }
  return file;
}

async function compressImage(input: Blob): Promise<Blob> {
  const file = await toDecodable(input);
  try {
    const bmp = await createImageBitmap(file);
    const { width, height } = scaleDown(bmp.width, bmp.height, MAX_IMAGE_SIDE);
    const canvas = document.createElement("canvas");
    canvas.width = width;
    canvas.height = height;
    canvas.getContext("2d")!.drawImage(bmp, 0, 0, width, height);
    bmp.close();
    const out = await new Promise<Blob | null>((r) =>
      canvas.toBlob(r, "image/jpeg", 0.82),
    );
    // Só troca se realmente ficou menor.
    return out && out.size < file.size ? out : file;
  } catch {
    return file; // formato que o navegador não decodifica (ex.: HEIC): envia o original
  }
}

// ---------- Adicionar anexo ----------
export interface AddInput {
  taskId: string;
  blob: Blob;
  mime: string;
  fileName: string;
  durationSeconds?: number;
}

export async function addAttachment({
  taskId,
  blob,
  mime,
  fileName,
  durationSeconds,
}: AddInput) {
  const archive = isArchive(mime, fileName);
  const kind = archive ? "arquivo" : kindFromMime(mime);
  if (!kind)
    throw new Error(
      "Tipo de arquivo não suportado (use imagem, PDF, áudio ou arquivo compactado).",
    );

  let data = blob;
  let finalMime = archive
    ? baseMime(mime) || "application/octet-stream"
    : baseMime(mime);
  if (kind === "foto" && finalMime !== "image/gif") {
    data = await compressImage(blob);
    if (data !== blob && data.type !== finalMime)
      finalMime = baseMime(data.type) || "image/jpeg";
  }
  if (data.size > MAX_BYTES) {
    throw new Error(
      `Arquivo muito grande (${formatBytes(data.size)}). O limite é ${formatBytes(MAX_BYTES)}.`,
    );
  }

  const id = crypto.randomUUID();
  const path = storagePath(await currentUserId(), taskId, id, finalMime);
  const name =
    finalMime === "image/jpeg" && !/\.jpe?g$/i.test(fileName)
      ? fileName.replace(/\.[^.]+$/, "") + ".jpg"
      : fileName;

  await putLocal({ id, path, mime: finalMime, blob: data, uploaded: false });
  const ts = new Date().toISOString();
  await db.execute(
    `INSERT INTO tsk_attachments
       (id, task_id, kind, storage_path, file_name, mime_type, size_bytes, duration_seconds, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [
      id,
      taskId,
      kind,
      path,
      name,
      finalMime,
      data.size,
      durationSeconds ?? null,
      ts,
      ts,
    ],
  );
  notify();
  void uploadPending();
}

// Restauração de backup: guarda o arquivo no cache local; o enviador o sobe ao Storage depois.
// O caminho é refeito com o usuário ATUAL (a política do Storage exige a pasta do próprio usuário).
export async function storeRestoredFile(
  taskId: string,
  attId: string,
  mime: string,
  blob: Blob,
): Promise<string> {
  const path = storagePath(await currentUserId(), taskId, attId, mime);
  await putLocal({
    id: attId,
    path,
    mime: baseMime(mime),
    blob,
    uploaded: false,
  });
  notify();
  return path;
}

// ---------- Envio em segundo plano ----------
let uploading = false;

export async function uploadPending(): Promise<void> {
  if (uploading || !navigator.onLine) return;
  uploading = true;
  try {
    for (const f of await allLocal()) {
      if (f.uploaded) continue;
      const { error } = await connector.client.storage
        .from(BUCKET)
        .upload(f.path, f.blob, { contentType: f.mime, upsert: true });
      if (error) {
        console.warn("Falha ao enviar anexo", f.path, error.message);
        await putLocal({ ...f, error: error.message });
        if (!navigator.onLine) break;
        continue; // tenta os outros; este será tentado de novo no próximo ciclo
      }
      await putLocal({ ...f, uploaded: true, error: undefined });
      notify();
    }
  } finally {
    uploading = false;
    notify();
  }
}

// Liga o enviador: ao voltar a internet e a cada 30 s. Retorna a função que o desliga.
export function startUploader(): () => void {
  const run = () => void uploadPending();
  window.addEventListener("online", run);
  const timer = window.setInterval(run, 30_000);
  run();
  return () => {
    window.removeEventListener("online", run);
    window.clearInterval(timer);
  };
}

// ---------- Abrir ----------
export async function openAttachment(
  att: Pick<TskAttachment, "id" | "storage_path" | "mime_type">,
): Promise<string> {
  return URL.createObjectURL(await getAttachmentBlob(att));
}

// Conteúdo do anexo: do cache local ou, se preciso, baixado do Storage (e guardado no cache).
export async function getAttachmentBlob(
  att: Pick<TskAttachment, "id" | "storage_path" | "mime_type">,
): Promise<Blob> {
  const local = await getLocal(att.id);
  if (local) return local.blob;

  if (!att.storage_path) throw new Error("Anexo sem caminho de arquivo.");
  if (!navigator.onLine)
    throw new Error(
      "Sem internet e este arquivo ainda não está salvo neste aparelho.",
    );

  const { data, error } = await connector.client.storage
    .from(BUCKET)
    .createSignedUrl(att.storage_path, 120);
  if (error || !data) {
    throw new Error(
      "O arquivo ainda não está disponível: o outro dispositivo pode não ter terminado o envio.",
    );
  }
  const res = await fetch(data.signedUrl);
  if (!res.ok) throw new Error("Não foi possível baixar o arquivo.");
  const blob = await res.blob();
  // Guarda uma cópia para abrir offline da próxima vez.
  await putLocal({
    id: att.id,
    path: att.storage_path,
    mime: att.mime_type ?? blob.type,
    blob,
    uploaded: true,
  });
  return blob;
}

// ---------- Apagar ----------
export async function removeAttachment(
  att: Pick<TskAttachment, "id" | "storage_path">,
) {
  const ts = new Date().toISOString();
  await db.execute(
    `UPDATE tsk_attachments SET deleted_at = ?, updated_at = ? WHERE id = ?`,
    [ts, ts, att.id],
  );
  const local = await getLocal(att.id);
  await delLocal(att.id);
  notify();
  // Se o arquivo já tinha subido, tenta limpar o Storage (se falhar, só sobra um arquivo órfão).
  if (att.storage_path && (!local || local.uploaded) && navigator.onLine) {
    connector.client.storage
      .from(BUCKET)
      .remove([att.storage_path])
      .catch(() => {});
  }
}

// ---------- Exclusão definitiva (lixeira) ----------
// Apaga do Storage e do cache local os arquivos dos anexos informados. Falha (sem apagar nada) se não
// conseguir remover do Storage, para não deixar arquivos órfãos sem registro.
export async function purgeAttachmentFiles(
  atts: { id: string; storage_path: string | null }[],
) {
  const paths = atts.map((a) => a.storage_path).filter((p): p is string => !!p);
  if (paths.length) {
    const { error } = await connector.client.storage.from(BUCKET).remove(paths);
    if (error)
      throw new Error(
        `Não foi possível apagar os arquivos do servidor: ${error.message}`,
      );
  }
  for (const a of atts) await delLocal(a.id);
  notify();
}
