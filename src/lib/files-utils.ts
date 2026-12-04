// Funções puras de anexos e localização (sem navegador, fáceis de testar).

export const BUCKET = "tsk-anexos";
export const MAX_BYTES = 25 * 1024 * 1024; // igual ao limite do bucket
export const MAX_IMAGE_SIDE = 1600; // px: reduz foto antes de enviar (economiza o plano gratuito)
export const MAX_AUDIO_SECONDS = 5 * 60;

export type AttachmentKind = "foto" | "pdf" | "audio" | "arquivo";

// "audio/webm;codecs=opus" -> "audio/webm"
export function baseMime(mime: string): string {
  return mime.split(";")[0].trim().toLowerCase();
}

const EXT: Record<string, string> = {
  "image/jpeg": "jpg",
  "image/png": "png",
  "image/webp": "webp",
  "image/gif": "gif",
  "image/heic": "heic",
  "image/heif": "heif",
  "application/pdf": "pdf",
  "audio/webm": "webm",
  "audio/ogg": "ogg",
  "audio/mp4": "m4a",
  "audio/aac": "aac",
  "audio/mpeg": "mp3",
  "audio/wav": "wav",
};

export function extFromMime(mime: string): string {
  return EXT[baseMime(mime)] ?? "bin";
}

export function kindFromMime(mime: string): AttachmentKind | null {
  const m = baseMime(mime);
  if (m.startsWith("image/")) return "foto";
  if (m === "application/pdf") return "pdf";
  if (m.startsWith("audio/")) return "audio";
  return null;
}

const ARCHIVE_RE =
  /\.(zip|7z|rar|tar|gz|tgz|bz2|tbz2?|xz|txz|zst|lz|lzma|z|cab|iso)$/i;
const ARCHIVE_MIMES = new Set([
  "application/zip",
  "application/x-zip-compressed",
  "application/x-7z-compressed",
  "application/vnd.rar",
  "application/x-rar-compressed",
  "application/x-tar",
  "application/gzip",
  "application/x-gzip",
  "application/x-bzip2",
  "application/x-xz",
  "application/zstd",
]);

export function isArchive(mime: string, fileName: string): boolean {
  return ARCHIVE_MIMES.has(baseMime(mime)) || ARCHIVE_RE.test(fileName);
}

// <user_id>/<task_id>/<attachment_id>.<ext>  — o primeiro nível é o que a política do Storage confere.
export function storagePath(
  userId: string,
  taskId: string,
  attachmentId: string,
  mime: string,
): string {
  return `${userId}/${taskId}/${attachmentId}.${extFromMime(mime)}`;
}

export function scaleDown(
  width: number,
  height: number,
  maxSide: number,
): { width: number; height: number } {
  const longest = Math.max(width, height);
  if (longest <= maxSide) return { width, height };
  const f = maxSide / longest;
  return { width: Math.round(width * f), height: Math.round(height * f) };
}

export function formatBytes(n: number | null): string {
  if (n === null || n === undefined) return "";
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(0)} KB`;
  return `${(n / 1024 / 1024).toFixed(1)} MB`;
}

export function formatDuration(sec: number): string {
  const s = Math.max(0, Math.round(sec));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
}

// Aceita "-23.5505, -46.6333", "-23.5505 -46.6333", "-23.5505,-46.6333" e vírgula decimal
// ("-23,5505; -46,6333" ou "-23,5 -46,6").
const NUM = "(-?\\d+(?:[.,]\\d+)?)";
const COORDS_RE = new RegExp(`^\\s*${NUM}\\s*(;|,|\\s)\\s*${NUM}\\s*$`);

export function parseCoords(text: string): { lat: number; lon: number } | null {
  const m = COORDS_RE.exec(text);
  if (!m) return null;
  // Com vírgula decimal, a vírgula não pode ser o separador (ex.: "1,2,3" é ambíguo).
  if (m[2] === "," && (m[1].includes(",") || m[3].includes(","))) return null;
  const lat = Number(m[1].replace(",", "."));
  const lon = Number(m[3].replace(",", "."));
  if (!Number.isFinite(lat) || !Number.isFinite(lon)) return null;
  if (lat < -90 || lat > 90 || lon < -180 || lon > 180) return null;
  return { lat, lon };
}

export function mapsUrl(lat: number, lon: number): string {
  return `https://www.google.com/maps?q=${lat},${lon}`;
}
