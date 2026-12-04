import type { ReactNode } from "react";
import { useState, type FormEvent } from "react";
import { useQuery } from "@powersync/react";
import type { TskFolder } from "../lib/schema";
import {
  createFolder,
  deleteFolder,
  renameFolder,
  type FolderKind,
} from "../lib/tasks";
import {
  IcoNext,
  IcoAll,
  IcoNone,
  IcoDone,
  IcoNote,
  IcoTrash,
  IcoEdit,
  IcoX,
  IcoTaskFolder,
  FOLDER_ICONS,
} from "./icons";

const KIND_ICON: Record<FolderKind, ReactNode> = {
  tarefas: <IcoTaskFolder />,
  notas: <IcoNote />,
};
// Ícone da pasta: o escolhido por você ou, sem escolha, o padrão do tipo (tarefas/notas).
const folderIcon = (f: { icon: string | null; kind: string | null }) => {
  const c = f.icon ? FOLDER_ICONS[f.icon] : undefined;
  return c ? <c.Icon /> : KIND_ICON[kindOf(f.kind)];
};
const kindOf = (k: string | null): FolderKind =>
  k === "notas" ? "notas" : "tarefas";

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
      ORDER BY (coalesce(f.kind, 'tarefas') = 'notas'), f.sort_order, lower(f.name)`,
  );
  const [name, setName] = useState("");
  const [newKind, setNewKind] = useState<FolderKind>("tarefas");
  const [renaming, setRenaming] = useState<{
    id: string;
    name: string;
    kind: FolderKind;
    icon: string | null;
  } | null>(null);

  async function add(e: FormEvent) {
    e.preventDefault();
    if (!name.trim()) return;
    await createFolder(name, newKind);
    setName("");
  }

  async function commitRename() {
    if (!renaming) return;
    const r = renaming;
    setRenaming(null);
    if (r.name.trim()) await renameFolder(r.id, r.name, r.kind, r.icon);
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
          <IcoNext />
        </button>
        <button
          className={selected === "all" ? "active" : ""}
          onClick={() => onSelect("all")}
          title="Todas as tarefas"
        >
          <IcoAll />
        </button>
        <button
          className={selected === "none" ? "active" : ""}
          onClick={() => onSelect("none")}
          title="Sem pasta"
        >
          <IcoNone />
        </button>
        <button
          className={selected === "done" ? "active" : ""}
          onClick={() => onSelect("done")}
          title="Concluídas"
        >
          <IcoDone />
        </button>
        <button
          className={selected === "notes" ? "active" : ""}
          onClick={() => onSelect("notes")}
          title="Notas"
        >
          <IcoNote />
        </button>
        <button
          className={selected === "trash" ? "active" : ""}
          onClick={() => onSelect("trash")}
          title="Lixeira"
        >
          <IcoTrash />
        </button>
        <hr />
        {folders.map((f) => (
          <button
            key={f.id}
            className={selected === f.id ? "active" : ""}
            onClick={() => onSelect(f.id)}
            title={`${f.name ?? ""}${f.pending > 0 ? ` (${f.pending})` : ""}`}
          >
            <span>{folderIcon(f)}</span>
            {!f.icon && <span>{folderShortName(f.name)}</span>}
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
        <span className="menu-ico">
          <IcoNext />
        </span>{" "}
        Próximas Tarefas
      </button>
      <button
        className={selected === "all" ? "active" : ""}
        onClick={() => onSelect("all")}
      >
        <span className="menu-ico">
          <IcoAll />
        </span>{" "}
        Todas as tarefas
      </button>
      <button
        className={selected === "none" ? "active" : ""}
        onClick={() => onSelect("none")}
      >
        <span className="menu-ico">
          <IcoNone />
        </span>{" "}
        Sem pasta
      </button>
      <button
        className={selected === "done" ? "active" : ""}
        onClick={() => onSelect("done")}
      >
        <span className="menu-ico">
          <IcoDone />
        </span>{" "}
        Concluídas
      </button>
      <button
        className={selected === "notes" ? "active" : ""}
        onClick={() => onSelect("notes")}
      >
        <span className="menu-ico">
          <IcoNote />
        </span>{" "}
        Notas
      </button>
      <button
        className={selected === "trash" ? "active" : ""}
        onClick={() => onSelect("trash")}
      >
        <span className="menu-ico">
          <IcoTrash />
        </span>{" "}
        Lixeira
      </button>
      <hr />
      {folders.map((f) =>
        renaming?.id === f.id ? (
          <div key={f.id} className="folder-edit">
            <input
              autoFocus
              value={renaming.name}
              onChange={(e) =>
                setRenaming({ ...renaming, name: e.target.value })
              }
              onKeyDown={(e) => {
                if (e.key === "Enter") commitRename();
                if (e.key === "Escape") setRenaming(null);
              }}
              aria-label="Nome da pasta"
            />
            <select
              value={renaming.kind}
              onChange={(e) =>
                setRenaming({ ...renaming, kind: e.target.value as FolderKind })
              }
              aria-label="Tipo da pasta"
            >
              <option value="tarefas">Tarefas</option>
              <option value="notas">Notas</option>
            </select>
            <div
              className="icon-picker"
              role="listbox"
              aria-label="Ícone da pasta"
            >
              <button
                type="button"
                className={`ghost small ${!renaming.icon ? "on" : ""}`}
                onClick={() => setRenaming({ ...renaming, icon: null })}
                title="Ícone padrão e as 4 letras iniciais"
              >
                Padrão
              </button>
              {Object.entries(FOLDER_ICONS).map(([key, { label, Icon }]) => (
                <button
                  key={key}
                  type="button"
                  role="option"
                  aria-selected={renaming.icon === key}
                  className={`ghost icon-btn ${renaming.icon === key ? "on" : ""}`}
                  title={label}
                  onClick={() => setRenaming({ ...renaming, icon: key })}
                >
                  <Icon />
                </button>
              ))}
            </div>
            <div className="inline">
              <button type="button" className="small" onClick={commitRename}>
                OK
              </button>
              <button
                type="button"
                className="ghost small"
                onClick={() => setRenaming(null)}
              >
                Cancelar
              </button>
            </div>
          </div>
        ) : (
          <div
            key={f.id}
            className={`folder-row ${selected === f.id ? "active" : ""}`}
          >
            <button onClick={() => onSelect(f.id)}>
              <span className="menu-ico">{folderIcon(f)}</span> {f.name}{" "}
              {f.pending > 0 && <small>({f.pending})</small>}
            </button>
            <button
              className="icon"
              title="Renomear pasta"
              onClick={() =>
                setRenaming({
                  id: f.id,
                  name: f.name ?? "",
                  kind: kindOf(f.kind),
                  icon: f.icon ?? null,
                })
              }
            >
              <IcoEdit />
            </button>
            <button
              className="icon"
              title="Apagar pasta"
              onClick={() => remove(f.id, f.name ?? "")}
            >
              <IcoX />
            </button>
          </div>
        ),
      )}
      <form onSubmit={add} className="folder-new">
        <input
          placeholder="Nova pasta"
          value={name}
          onChange={(e) => setName(e.target.value)}
        />
        <div className="inline">
          <select
            value={newKind}
            onChange={(e) => setNewKind(e.target.value as FolderKind)}
            aria-label="Tipo da nova pasta"
          >
            <option value="tarefas">Pasta de tarefas</option>
            <option value="notas">Pasta de notas</option>
          </select>
          <button>+</button>
        </div>
      </form>
    </nav>
  );
}
