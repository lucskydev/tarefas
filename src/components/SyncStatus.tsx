import { useEffect, useState } from "react";
import { useStatus } from "@powersync/react";
import { db } from "../lib/powersync-db";

// Indicador do spike: rede do navegador, conexão com o PowerSync e fila de envio.
export default function SyncStatus() {
  const status = useStatus();
  const [online, setOnline] = useState(navigator.onLine);
  const [pending, setPending] = useState(0);
  const [open, setOpen] = useState(false);

  useEffect(() => {
    const on = () => setOnline(true);
    const off = () => setOnline(false);
    window.addEventListener("online", on);
    window.addEventListener("offline", off);
    return () => {
      window.removeEventListener("online", on);
      window.removeEventListener("offline", off);
    };
  }, []);

  useEffect(() => {
    let alive = true;
    db.getUploadQueueStats()
      .then((s) => alive && setPending(s.count))
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, [status]);

  const busy =
    status.dataFlowStatus.uploading || status.dataFlowStatus.downloading;
  let label = "Offline";
  let cls = "off";
  if (online && status.connected) {
    label = busy ? "Sincronizando…" : "Sincronizado";
    cls = busy ? "wait" : "ok";
  } else if (online) {
    label = "Conectando…";
    cls = "wait";
  }

  const err =
    status.dataFlowStatus.downloadError ?? status.dataFlowStatus.uploadError;
  const errText = err ? String((err as Error).message ?? err) : "";
  if (errText) cls = "off";

  // Só uma bolinha: verde = sincronizado, laranja = sincronizando, vermelho = erro/offline. O texto abre ao clicar.
  return (
    <div className="sync-wrap">
      <button
        type="button"
        className={`ghost icon-btn sync ${cls}`}
        onClick={() => setOpen((o) => !o)}
        aria-label={label}
        title={label}
      >
        <span className="dot" />
      </button>
      {open && (
        <div className="sync-pop" role="status" onClick={() => setOpen(false)}>
          <strong>{label}</strong>
          {pending > 0 && <div>{pending} pendente(s) de envio</div>}
          {errText && <div className="error">Erro: {errText}</div>}
          <small>
            {status.hasSynced
              ? "Primeira sincronização concluída"
              : "Aguardando a primeira sincronização"}
          </small>
        </div>
      )}
    </div>
  );
}
