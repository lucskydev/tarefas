import { useState } from 'react';
import { useQuery } from '@powersync/react';
import type { TskTask } from '../lib/schema';
import type { FolderSelection } from './Folders';
import {
  completeTask,
  deleteTask,
  reopenTask,
  setPriority,
  type Priority,
} from '../lib/tasks';

type Row = TskTask & { id: string; att_count: number };

const PRIORITIES: Priority[] = ['alta', 'normal', 'baixa'];

function fmtDue(t: Row): string | null {
  if (!t.due_at) return null;
  const d = new Date(t.due_at);
  return t.due_has_time
    ? d.toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' })
    : d.toLocaleDateString('pt-BR');
}

function isOverdue(t: Row): boolean {
  return !!t.due_at && !t.completed_at && new Date(t.due_at).getTime() < Date.now();
}

interface Props {
  folder: FolderSelection;
  selectedId: string | null;
  onOpen: (id: string, mode: 'view' | 'edit') => void;
  onDeleted: (id: string) => void;
}

export default function Tasks({ folder, selectedId, onOpen, onDeleted }: Props) {
  const [showDone, setShowDone] = useState(false);

  const where: string[] = ['t.deleted_at IS NULL'];
  const params: unknown[] = [];
  if (folder === 'none') where.push('t.folder_id IS NULL');
  else if (folder !== 'all') {
    where.push('t.folder_id = ?');
    params.push(folder);
  }
  if (!showDone) where.push('t.completed_at IS NULL');

  const { data: tasks } = useQuery<Row>(
    `SELECT t.*,
            (SELECT count(*) FROM tsk_attachments a WHERE a.task_id = t.id AND a.deleted_at IS NULL) AS att_count
       FROM tsk_tasks t
      WHERE ${where.join(' AND ')}
      ORDER BY (t.completed_at IS NOT NULL),
               CASE t.priority WHEN 'alta' THEN 0 WHEN 'normal' THEN 1 ELSE 2 END,
               (t.due_at IS NULL), t.due_at, t.created_at`,
    params
  );

  return (
    <section className="tasks">
      <label className="toggle">
        <input type="checkbox" checked={showDone} onChange={(e) => setShowDone(e.target.checked)} /> Mostrar concluídas
      </label>
      {tasks.length === 0 && <p className="empty">Nenhuma tarefa aqui.</p>}
      <ul>
        {tasks.map((t) => (
          <li key={t.id} className={`task ${t.completed_at ? 'done' : ''} prio-${t.priority} ${selectedId === t.id ? 'selected' : ''}`}>
            <input
              type="checkbox"
              checked={!!t.completed_at}
              onChange={() => (t.completed_at ? reopenTask(t.id) : completeTask(t))}
              aria-label="Concluir"
            />
            <div className="body">
              <button type="button" className="title" onClick={() => onOpen(t.id, 'view')}>
                {t.title}
              </button>
              {t.description && <div className="desc">{t.description}</div>}
              <div className="meta">
                {fmtDue(t) && <span className={isOverdue(t) ? 'overdue' : ''}>⏰ {fmtDue(t)}</span>}
                {t.recurrence && <span>🔁 {t.recurrence}</span>}
                {t.link && (
                  <a href={t.link} target="_blank" rel="noreferrer noopener">
                    🔗 link
                  </a>
                )}
                {t.latitude !== null && t.longitude !== null && (
                  <a href={`https://www.google.com/maps?q=${t.latitude},${t.longitude}`} target="_blank" rel="noreferrer noopener">
                    📍 {t.location_label || 'local'}
                  </a>
                )}
                {t.att_count > 0 && <span>📎 {t.att_count}</span>}
                {t.completed_at && <span>✔ {new Date(t.completed_at).toLocaleDateString('pt-BR')}</span>}
              </div>
            </div>
            <select value={t.priority ?? 'normal'} onChange={(e) => setPriority(t.id, e.target.value as Priority)} title="Prioridade">
              {PRIORITIES.map((p) => (
                <option key={p} value={p}>
                  {p}
                </option>
              ))}
            </select>
            <button className="icon" title="Editar" onClick={() => onOpen(t.id, 'edit')}>
              ✎
            </button>
            <button className="icon" title="Apagar" onClick={async () => {
                if (!confirm('Apagar a tarefa?')) return;
                await deleteTask(t.id);
                onDeleted(t.id);
              }}>
              ×
            </button>
          </li>
        ))}
      </ul>
    </section>
  );
}
