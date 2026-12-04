import { useState } from "react";
import { Capacitor } from "@capacitor/core";
import {
  createBackup,
  downloadBackup,
  type BackupProgress,
} from "../lib/backup";
import { IcoWait, IcoSave } from "./icons";

// Backup completo (.zip com tarefas, notas e anexos). Por enquanto só no site.
export default function BackupButton() {
  const [busy, setBusy] = useState(false);
  const [progress, setProgress] = useState<BackupProgress | null>(null);

  if (Capacitor.isNativePlatform()) return null;

  async function run() {
    if (busy) return;
    if (
      !navigator.onLine &&
      !confirm(
        "Sem internet: anexos que ainda não estão neste aparelho ficarão de fora do backup. Continuar?",
      )
    )
      return;
    setBusy(true);
    try {
      const r = await createBackup(setProgress);
      downloadBackup(r);
      const falhas = r.failed.length
        ? `\n\n${r.failed.length} anexo(s) não puderam ser incluídos (veja o index.html dentro do arquivo).`
        : "";
      alert(
        `Backup concluído: ${r.tasks} tarefa(s), ${r.notes} nota(s) e ${r.attachments} anexo(s).\nArquivo: ${r.fileName}${falhas}`,
      );
    } catch (e) {
      alert(`Não foi possível gerar o backup: ${(e as Error).message}`);
    } finally {
      setBusy(false);
      setProgress(null);
    }
  }

  return (
    <button
      className="ghost icon-btn no-print"
      onClick={run}
      disabled={busy}
      aria-label="Fazer backup completo"
      title="Backup completo (tarefas, notas e anexos)"
    >
      {busy ? (
        <>
          <IcoWait />{" "}
          {progress && progress.total
            ? `${progress.done}/${progress.total}`
            : "…"}
        </>
      ) : (
        <IcoSave />
      )}
    </button>
  );
}
