// Abrir, salvar e compartilhar anexos no app Android (o WebView não abre PDF nem salva imagem sozinho).
import { Capacitor, registerPlugin } from "@capacitor/core";
import { Directory, Filesystem } from "@capacitor/filesystem";

interface FileBridge {
  viewFile(o: { path: string; mime: string }): Promise<void>;
  shareFile(o: { path: string; mime: string }): Promise<void>;
  saveToDownloads(o: {
    path: string;
    mime: string;
    name: string;
  }): Promise<{ location?: string }>;
}

export const isNative = Capacitor.isNativePlatform();
const bridge = isNative ? registerPlugin<FileBridge>("FileBridge") : null;

const CHUNK = 768 * 1024; // múltiplo de 3: cada pedaço vira base64 válido sozinho

function toBase64(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(String(r.result).split(",")[1] ?? "");
    r.onerror = () => reject(r.error);
    r.readAsDataURL(blob);
  });
}

// Grava o conteúdo na pasta de cache do app e devolve o caminho relativo.
async function writeToCache(blob: Blob, fileName: string): Promise<string> {
  const safe =
    fileName.replace(/[\\/:*?"<>|\u0000-\u001f]/g, "_").slice(-80) || "arquivo";
  const path = `anexos/${Date.now()}-${safe}`;
  for (let off = 0; off < blob.size || off === 0; off += CHUNK) {
    const data = await toBase64(blob.slice(off, off + CHUNK));
    if (off === 0)
      await Filesystem.writeFile({
        path,
        data,
        directory: Directory.Cache,
        recursive: true,
      });
    else
      await Filesystem.appendFile({ path, data, directory: Directory.Cache });
    if (blob.size === 0) break;
  }
  return path;
}

export async function nativeView(blob: Blob, fileName: string, mime: string) {
  await bridge!.viewFile({ path: await writeToCache(blob, fileName), mime });
}

export async function nativeShare(blob: Blob, fileName: string, mime: string) {
  await bridge!.shareFile({ path: await writeToCache(blob, fileName), mime });
}

export async function nativeSave(
  blob: Blob,
  fileName: string,
  mime: string,
): Promise<string> {
  const r = await bridge!.saveToDownloads({
    path: await writeToCache(blob, fileName),
    mime,
    name: fileName,
  });
  return r.location ?? "";
}
