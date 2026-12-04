import { useRef, useState } from "react";
import { Capacitor } from "@capacitor/core";
import {
  applyRestore,
  describePlan,
  loadBackup,
  planIsEmpty,
  type RestoreProgress,
} from "../lib/restore";
import { uploadPending } from "../lib/files";
import { IcoWait, IcoUpload } from "./icons";

// Restaurar a partir de um backup .zip. Por enquanto só no site.
export default function RestoreButton() {
  const input = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const [progress, setProgress] = useState<RestoreProgress | null>(null);

  if (Capacitor.isNativePlatform()) return null;

  async function onPick(file: File | undefined) {
    if (!file || busy) return;
    setBusy(true);
    try {
      const b = await loadBackup(file);
      if (planIsEmpty(b.plan)) {
        alert(
          "Nada a restaurar: tudo o que está neste backup já existe na conta.",
        );
        return;
      }
      const ok = confirm(
        `Restaurar a partir de "${file.name}"?\n\n${describePlan(b.plan)}\n\nNada do que existe hoje será apagado ou alterado.`,
      );
      if (!ok) return;
      const { failedFiles } = await applyRestore(b, setProgress);
      void uploadPending(); // sobe os anexos restaurados ao Storage
      alert(
        "Restauração concluída. Os dados serão sincronizados com os outros aparelhos." +
          (failedFiles.length
            ? `\n\n${failedFiles.length} anexo(s) não puderam ser restaurados:\n${failedFiles.join("\n")}`
            : ""),
      );
    } catch (e) {
      alert(`Não foi possível restaurar: ${(e as Error).message}`);
    } finally {
      setBusy(false);
      setProgress(null);
      if (input.current) input.current.value = "";
    }
  }

  return (
    <>
      <input
        ref={input}
        type="file"
        accept=".zip,application/zip"
        hidden
        onChange={(e) => onPick(e.target.files?.[0])}
      />
      <button
        className="ghost icon-btn no-print"
        onClick={() => input.current?.click()}
        disabled={busy}
        aria-label="Restaurar a partir de um backup"
        title="Restaurar a partir de um backup (.zip)"
      >
        {busy ? (
          <>
            <IcoWait />{" "}
            {progress && progress.total
              ? `${progress.done}/${progress.total}`
              : "…"}
          </>
        ) : (
          <IcoUpload />
        )}
      </button>
    </>
  );
}
