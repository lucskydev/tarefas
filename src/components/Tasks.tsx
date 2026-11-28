import { useState, type FormEvent } from 'react';
import { useQuery } from '@powersync/react';
import type { TskTask } from '../lib/schema';
import type { FolderSelection } from './Folders';
import EditTask from './EditTask';
import {
  completeTask,
  createTask,
  deleteTask,
  reopenTask,
  setPriority,
  type Priority,
  type Recurrence,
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

export default function Tasks({ folder }: { folder: FolderSelection }) {
  const [showDone, setShowDone] = useState(false);
  const [editing, setEditing] = useState<Row | null>(null);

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
      <NewTaskForm folder={folder} />
      <label className="toggle">
        <input type="checkbox" checked={showDone} onChange={(e) => setShowDone(e.target.checked)} /> Mostrar concluídas
      </label>
      {tasks.length === 0 && <p className="empty">Nenhuma tarefa aqui.</p>}
      <ul>
        {tasks.map((t) => (
          <li key={t.id} className={`task ${t.completed_at ? 'done' : ''} prio-${t.priority}`}>
            <input
              type="checkbox"
              checked={!!t.completed_at}
              onChange={() => (t.completed_at ? reopenTask(t.id) : completeTask(t))}
              aria-label="Concluir"
            />
            <div className="body">
              <div className="title">{t.title}</div>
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
            <button className="icon" title="Editar" onClick={() => setEditing(t)}>
              ✎
            </button>
            <button className="icon" title="Apagar" onClick={() => confirm('Apagar a tarefa?') && deleteTask(t.id)}>
              ×
            </button>
          </li>
        ))}
      </ul>
      {editing && <EditTask key={editing.id} task={editing} onClose={() => setEditing(null)} />}
    </section>
  );
}

function NewTaskForm({ folder }: { folder: FolderSelection }) {
  const [title, setTitle] = useState('');
  const [open, setOpen] = useState(false);
  const [description, setDescription] = useState('');
  const [priority, setPriorityState] = useState<Priority>('normal');
  const [hasDue, setHasDue] = useState(false);
  const [hasTime, setHasTime] = useState(false);
  const [dueDate, setDueDate] = useState('');
  const [dueTime, setDueTime] = useState('09:00');
  const [recurrence, setRecurrence] = useState<Recurrence | ''>('');
  const [link, setLink] = useState('');

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (!title.trim()) return;

    let dueAt: string | null = null;
    if (hasDue && dueDate) {
      // Data/hora local do usuário -> ISO em UTC.
      dueAt = new Date(`${dueDate}T${hasTime ? dueTime : '00:00'}`).toISOString();
    }

    await createTask({
      title,
      description,
      folderId: folder === 'all' || folder === 'none' ? null : folder,
      priority,
      dueAt,
      dueHasTime: hasDue && hasTime,
      recurrence: recurrence || null,
      link,
    });

    setTitle('');
    setDescription('');
    setPriorityState('normal');
    setHasDue(false);
    setHasTime(false);
    setDueDate('');
    setRecurrence('');
    setLink('');
  }

  return (
    <form onSubmit={submit} className="new-task card">
      <div className="inline">
        <input placeholder="Nova tarefa…" value={title} onChange={(e) => setTitle(e.target.value)} />
        <button type="button" className="ghost" onClick={() => setOpen(!open)}>
          {open ? 'Menos' : 'Mais'}
        </button>
        <button>Adicionar</button>
      </div>
      {open && (
        <div className="extra">
          <textarea placeholder="Descrição" value={description} onChange={(e) => setDescription(e.target.value)} />
          <label>
            Prioridade
            <select value={priority} onChange={(e) => setPriorityState(e.target.value as Priority)}>
              {PRIORITIES.map((p) => (
                <option key={p}>{p}</option>
              ))}
            </select>
          </label>
          <label className="toggle">
            <input type="checkbox" checked={hasDue} onChange={(e) => setHasDue(e.target.checked)} /> Definir prazo
          </label>
          {hasDue && (
            <div className="inline">
              <input type="date" value={dueDate} onChange={(e) => setDueDate(e.target.value)} required />
              <label className="toggle">
                <input type="checkbox" checked={hasTime} onChange={(e) => setHasTime(e.target.checked)} /> Com hora
              </label>
              {hasTime && <input type="time" value={dueTime} onChange={(e) => setDueTime(e.target.value)} />}
            </div>
          )}
          <label>
            Recorrência
            <select value={recurrence} onChange={(e) => setRecurrence(e.target.value as Recurrence | '')}>
              <option value="">não repete</option>
              <option value="mensal">mensal</option>
              <option value="semestral">semestral</option>
              <option value="anual">anual</option>
            </select>
          </label>
          {recurrence && !hasDue && <p className="hint">Sem prazo, a próxima ocorrência conta a partir da data da conclusão.</p>}
          <label>
            Link
            <input type="url" placeholder="https://…" value={link} onChange={(e) => setLink(e.target.value)} />
          </label>
        </div>
      )}
    </form>
  );
}
