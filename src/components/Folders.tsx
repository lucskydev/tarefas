import { useState, type FormEvent } from 'react';
import { useQuery } from '@powersync/react';
import type { TskFolder } from '../lib/schema';
import { createFolder, deleteFolder } from '../lib/tasks';

export type FolderSelection = 'all' | 'none' | string; // 'all' = todas, 'none' = sem pasta, senão o id

interface Props {
  selected: FolderSelection;
  onSelect: (s: FolderSelection) => void;
}

export default function Folders({ selected, onSelect }: Props) {
  const { data: folders } = useQuery<TskFolder & { id: string; pending: number }>(
    `SELECT f.*,
            (SELECT count(*) FROM tsk_tasks t
              WHERE t.folder_id = f.id AND t.deleted_at IS NULL AND t.completed_at IS NULL) AS pending
       FROM tsk_folders f
      WHERE f.deleted_at IS NULL
      ORDER BY f.sort_order, lower(f.name)`
  );
  const [name, setName] = useState('');

  async function add(e: FormEvent) {
    e.preventDefault();
    if (!name.trim()) return;
    await createFolder(name);
    setName('');
  }

  async function remove(id: string, folderName: string) {
    if (!confirm(`Apagar a pasta "${folderName}" e as tarefas dela?`)) return;
    await deleteFolder(id);
    if (selected === id) onSelect('all');
  }

  return (
    <nav className="folders">
      <button className={selected === 'all' ? 'active' : ''} onClick={() => onSelect('all')}>
        Todas as tarefas
      </button>
      <button className={selected === 'none' ? 'active' : ''} onClick={() => onSelect('none')}>
        Sem pasta
      </button>
      <hr />
      {folders.map((f) => (
        <div key={f.id} className={`folder-row ${selected === f.id ? 'active' : ''}`}>
          <button onClick={() => onSelect(f.id)}>
            {f.name} {f.pending > 0 && <small>({f.pending})</small>}
          </button>
          <button className="icon" title="Apagar pasta" onClick={() => remove(f.id, f.name ?? '')}>
            ×
          </button>
        </div>
      ))}
      <form onSubmit={add} className="inline">
        <input placeholder="Nova pasta" value={name} onChange={(e) => setName(e.target.value)} />
        <button>+</button>
      </form>
    </nav>
  );
}
