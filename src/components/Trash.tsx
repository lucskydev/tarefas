import { useState } from "react";
import { useQuery } from "@powersync/react";
import type { TskTask } from "../lib/schema";
import { purgeTasks, restoreTask } from "../lib/trash";
import { IcoNote, IcoClip } from "./icons";

type Row = TskTask & { id: string; att_count: number };

export default function Trash() {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const { data: rows } = useQuery<Row>(
    `SELECT t.*,
            (SELECT count(*) FROM tsk_attachments a
              WHERE a.task_id = t.id AND (a.deleted_at IS NULL OR substr(a.deleted_at, 1, 19) = substr(t.deleted_at, 1, 19))) AS att_count
       FROM tsk_tasks t
      WHERE t.deleted_at IS NOT NULL
      ORDER BY t.deleted_at DESC`,
  );

  async function run(fn: () => Promise<void>) {
    setBusy(true);
    setError(null);
    try {
      await fn();
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="tasks">
      <div className="inline">
        <strong>Lixeira</strong>
        <button
          className="ghost small"
          disabled={busy || rows.length === 0}
          onClick={() =>
            confirm(
              `Excluir DEFINITIVAMENTE ${rows.length} item(ns) e todos os anexos? Não há como desfazer.`,
            ) && run(() => purgeTasks(rows.map((r) => r.id)))
          }
        >
          Esvaziar lixeira
        </button>
      </div>
      <p className="hint">
        Itens apagados ficam aqui com os anexos. Restaurar traz tudo de volta;
        excluir definitivamente apaga também os arquivos.
      </p>
      {error && <p className="error">{error}</p>}
      {rows.length === 0 && <p className="empty">A lixeira está vazia.</p>}
      <ul>
        {rows.map((t) => (
          <li key={t.id} className="task">
            <div className="body">
              <div className="title" style={{ fontWeight: 600 }}>
                {t.is_note ? <IcoNote /> : null}
                {t.title}
              </div>
              <div className="meta">
                <span>
                  apagada em{" "}
                  {t.deleted_at
                    ? new Date(t.deleted_at).toLocaleString("pt-BR", {
                        dateStyle: "short",
                        timeStyle: "short",
                      })
                    : ""}
                </span>
                {t.att_count > 0 && (
                  <span>
                    <IcoClip /> {t.att_count}
                  </span>
                )}
              </div>
              <div className="inline" style={{ marginTop: 6 }}>
                <button
                  className="small"
                  disabled={busy}
                  onClick={() => run(() => restoreTask(t.id))}
                >
                  Restaurar
                </button>
                <button
                  className="ghost small"
                  disabled={busy}
                  onClick={() =>
                    confirm(
                      `Excluir definitivamente "${t.title}" e os anexos? Não há como desfazer.`,
                    ) && run(() => purgeTasks([t.id]))
                  }
                >
                  Excluir definitivamente
                </button>
              </div>
            </div>
          </li>
        ))}
      </ul>
    </section>
  );
}
