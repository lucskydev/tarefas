import { useState, type FormEvent } from "react";
import { useQuery } from "@powersync/react";
import type { TskFolder } from "../lib/schema";
import { createFolder, deleteFolder, renameFolder } from "../lib/tasks";

// Nome abreviado para o menu recolhido: os 4 primeiros caracteres.
export function folderShortName(name: string | null): string {
  return (
    Array.from((name ?? "").trim())
      .slice(0, 4)
      .join("") || "?"
  );
}

// 'next' = Próximas Tarefas, 'all' = todas pendentes, 'none' = sem pasta, 'done' = concluídas, senão o id da pasta
export type FolderSelection =
  "next" | "all" | "none" | "done" | "notes" | "trash" | string;
export const isFolderId = (s: FolderSelection) =>
  !["next", "all", "none", "done", "notes", "trash"].includes(s);

interface Props {
  selected: FolderSelection;
  onSelect: (s: FolderSelection) => void;
  collapsed?: boolean;
}

export default function Folders({
  selected,
  onSelect,
  collapsed = false,
}: Props) {
  const { data: folders } = useQuery<
    TskFolder & { id: string; pending: number }
  >(
    `SELECT f.*,
            (SELECT count(*) FROM tsk_tasks t
              WHERE t.folder_id = f.id AND t.deleted_at IS NULL AND t.completed_at IS NULL AND coalesce(t.is_note, 0) = 0) AS pending
       FROM tsk_folders f
      WHERE f.deleted_at IS NULL
      ORDER BY f.sort_order, lower(f.name)`,
  );
  const [name, setName] = useState("");
  const [renaming, setRenaming] = useState<{ id: string; name: string } | null>(
    null,
  );

  async function add(e: FormEvent) {
    e.preventDefault();
    if (!name.trim()) return;
    await createFolder(name);
    setName("");
  }

  async function commitRename() {
    if (!renaming) return;
    const r = renaming;
    setRenaming(null);
    if (r.name.trim()) await renameFolder(r.id, r.name);
  }

  async function remove(id: string, folderName: string) {
    if (!confirm(`Apagar a pasta "${folderName}" e as tarefas dela?`)) return;
    await deleteFolder(id);
    if (selected === id) onSelect("next");
  }

  if (collapsed) {
    // Modo compacto: só ícones. Pastas usam a primeira letra do nome.
    return (
      <nav className="folders mini" aria-label="Pastas">
        <button
          className={selected === "next" ? "active" : ""}
          onClick={() => onSelect("next")}
          title="Próximas Tarefas"
        >
          📅
        </button>
        <button
          className={selected === "all" ? "active" : ""}
          onClick={() => onSelect("all")}
          title="Todas as tarefas"
        >
          📋
        </button>
        <button
          className={selected === "none" ? "active" : ""}
          onClick={() => onSelect("none")}
          title="Sem pasta"
        >
          ○
        </button>
        <button
          className={selected === "done" ? "active" : ""}
          onClick={() => onSelect("done")}
          title="Concluídas"
        >
          ✔
        </button>
        <button
          className={selected === "notes" ? "active" : ""}
          onClick={() => onSelect("notes")}
          title="Notas"
        >
          📝
        </button>
        <button
          className={selected === "trash" ? "active" : ""}
          onClick={() => onSelect("trash")}
          title="Lixeira"
        >
          🗑
        </button>
        <hr />
        {folders.map((f) => (
          <button
            key={f.id}
            className={selected === f.id ? "active" : ""}
            onClick={() => onSelect(f.id)}
            title={`${f.name ?? ""}${f.pending > 0 ? ` (${f.pending})` : ""}`}
          >
            {folderShortName(f.name)}
          </button>
        ))}
      </nav>
    );
  }

  return (
    <nav className="folders">
      <button
        className={selected === "next" ? "active" : ""}
        onClick={() => onSelect("next")}
      >
        Próximas Tarefas
      </button>
      <button
        className={selected === "all" ? "active" : ""}
        onClick={() => onSelect("all")}
      >
        Todas as tarefas
      </button>
      <button
        className={selected === "none" ? "active" : ""}
        onClick={() => onSelect("none")}
      >
        Sem pasta
      </button>
      <button
        className={selected === "done" ? "active" : ""}
        onClick={() => onSelect("done")}
      >
        Concluídas
      </button>
      <button
        className={selected === "notes" ? "active" : ""}
        onClick={() => onSelect("notes")}
      >
        Notas
      </button>
      <button
        className={selected === "trash" ? "active" : ""}
        onClick={() => onSelect("trash")}
      >
        Lixeira
      </button>
      <hr />
      {folders.map((f) =>
        renaming?.id === f.id ? (
          <input
            key={f.id}
            autoFocus
            value={renaming.name}
            onChange={(e) => setRenaming({ id: f.id, name: e.target.value })}
            onBlur={commitRename}
            onKeyDown={(e) => {
              if (e.key === "Enter") commitRename();
              if (e.key === "Escape") setRenaming(null);
            }}
            aria-label="Novo nome da pasta"
          />
        ) : (
          <div
            key={f.id}
            className={`folder-row ${selected === f.id ? "active" : ""}`}
          >
            <button onClick={() => onSelect(f.id)}>
              {f.name} {f.pending > 0 && <small>({f.pending})</small>}
            </button>
            <button
              className="icon"
              title="Renomear pasta"
              onClick={() => setRenaming({ id: f.id, name: f.name ?? "" })}
            >
              ✎
            </button>
            <button
              className="icon"
              title="Apagar pasta"
              onClick={() => remove(f.id, f.name ?? "")}
            >
              ×
            </button>
          </div>
        ),
      )}
      <form onSubmit={add} className="inline">
        <input
          placeholder="Nova pasta"
          value={name}
          onChange={(e) => setName(e.target.value)}
        />
        <button>+</button>
      </form>
    </nav>
  );
}
