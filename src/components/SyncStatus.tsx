import { useEffect, useState } from "react";
import { useStatus } from "@powersync/react";
import { db } from "../lib/powersync-db";

// Indicador do spike: rede do navegador, conexão com o PowerSync e fila de envio.
export default function SyncStatus() {
  const status = useStatus();
  const [online, setOnline] = useState(navigator.onLine);
  const [pending, setPending] = useState(0);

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

  let label = "Offline";
  let cls = "off";
  if (online && status.connected) {
    label =
      status.dataFlowStatus.uploading || status.dataFlowStatus.downloading
        ? "Sincronizando…"
        : "Sincronizado";
    cls = "ok";
  } else if (online) {
    label = "Conectando…";
    cls = "wait";
  }

  const err =
    status.dataFlowStatus.downloadError ?? status.dataFlowStatus.uploadError;
  const errText = err ? String((err as Error).message ?? err) : "";

  return (
    <div
      className={`sync ${cls}`}
      title={
        status.hasSynced
          ? "Primeira sincronização concluída"
          : "Aguardando a primeira sincronização"
      }
    >
      <span className="dot" /> {label}
      {pending > 0 && (
        <span className="pending"> · {pending} pendente(s) de envio</span>
      )}
      {online && errText && (
        <span
          className="error"
          style={{
            fontSize: ".75rem",
            maxWidth: 260,
            overflowWrap: "anywhere",
          }}
        >
          {" "}
          · erro{status.dataFlowStatus.uploadError ? " de envio" : ""}:{" "}
          {errText}
        </span>
      )}
    </div>
  );
}
