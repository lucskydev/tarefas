import { useEffect, useState, type FormEvent } from 'react';
import { connector, db, startSync } from './lib/powersync-db';
import { clearStoredSession, readStoredUserId } from './lib/connector';
import Login from './components/Login';
import Folders, { type FolderSelection } from './components/Folders';
import Tasks from './components/Tasks';
import TaskPanel, { type NewDraft, type PanelMode } from './components/TaskPanel';
import SyncStatus from './components/SyncStatus';
import Report from './components/Report';
import { applyTheme, getTheme, type Theme } from './lib/theme';
import { clearLocalFiles, pendingFileIds, startUploader } from './lib/files';

const SESSION_CHECK_TIMEOUT_MS = 3000;
const SIGNOUT_TIMEOUT_MS = 4000;

// Descobre quem está logado SEM depender da internet.
// getSession() tenta renovar um token expirado pela rede e, offline, fica tentando de novo por muito
// tempo (tela em branco). Então damos poucos segundos e, se a rede não responder, entramos com a
// sessão guardada. Só vai para o login se o servidor RECUSAR a sessão (ex.: revogada) ou se não houver nenhuma.
async function resolveUserId(): Promise<string | null> {
  const stored = readStoredUserId();
  try {
    const result = await Promise.race([
      connector.client.auth.getSession(),
      new Promise<'timeout'>((resolve) => setTimeout(() => resolve('timeout'), SESSION_CHECK_TIMEOUT_MS)),
    ]);
    if (result === 'timeout') return stored;
    if (result.data.session) return result.data.session.user.id;
    return result.error?.name === 'AuthRetryableFetchError' ? stored : null;
  } catch {
    return stored;
  }
}

export default function App() {
  const [userId, setUserId] = useState<string | null>(null);
  const [ready, setReady] = useState(false);
  const [folder, setFolder] = useState<FolderSelection>('all');
  const [theme, setTheme] = useState<Theme>(getTheme);
  const [collapsed, setCollapsed] = useState<boolean>(() => {
    try {
      const v = localStorage.getItem('tsk-sidebar');
      return v === null ? window.innerWidth <= 700 : v === '1';
    } catch {
      return false;
    }
  });
  const [panel, setPanel] = useState<{ taskId: string | null; draft: NewDraft | null; mode: PanelMode } | null>(null);
  const [newTitle, setNewTitle] = useState('');
  const [view, setView] = useState<'tarefas' | 'relatorio'>('tarefas');

  // A sessão do Supabase fica guardada no navegador, então abre offline também.
  useEffect(() => {
    let alive = true;
    resolveUserId().then((id) => {
      if (!alive) return;
      setUserId(id);
      setReady(true);
    });
    // INITIAL_SESSION é ignorado de propósito: offline ele chega "sem sessão" e jogaria você no login.
    const { data: sub } = connector.client.auth.onAuthStateChange((event, s) => {
      if (event === 'SIGNED_OUT') setUserId(null);
      else if (event !== 'INITIAL_SESSION' && s) setUserId(s.user.id);
    });
    return () => {
      alive = false;
      sub.subscription.unsubscribe();
    };
  }, []);

  useEffect(() => {
    if (!userId) return;
    startSync().catch((e) => console.error('Falha ao iniciar a sincronização', e));
    return startUploader(); // envia anexos pendentes quando houver internet
  }, [userId]);

  // A tarefa nova só é gravada ao clicar em Salvar no painel.
  function startNewTask(e: FormEvent) {
    e.preventDefault();
    if (!newTitle.trim()) return;
    setView('tarefas');
    setPanel({
      taskId: null,
      draft: { title: newTitle.trim(), folderId: folder === 'all' || folder === 'none' ? null : folder },
      mode: 'edit',
    });
    setNewTitle('');
  }

  function toggleSidebar() {
    const next = !collapsed;
    setCollapsed(next);
    try {
      localStorage.setItem('tsk-sidebar', next ? '1' : '0');
    } catch {
      /* ignora */
    }
  }

  function cycleTheme() {
    const isDark = document.documentElement.getAttribute('data-theme') === 'dark' ||
      (theme === 'auto' && window.matchMedia('(prefers-color-scheme: dark)').matches);
    const next: Theme = isDark ? 'light' : 'dark';
    setTheme(next);
    applyTheme(next);
  }

  async function logout() {
    // Sair apaga os dados locais: avisa se ainda há alterações que não chegaram ao servidor.
    const { count } = await db.getUploadQueueStats();
    const files = (await pendingFileIds()).size;
    if (count + files > 0) {
      const what = [count > 0 && `${count} alteração(ões)`, files > 0 && `${files} anexo(s)`].filter(Boolean).join(' e ');
      if (!confirm(`Ainda há ${what} não enviado(s) ao servidor. Serão PERDIDOS se você sair agora. Sair mesmo assim?`)) return;
    }
    await clearLocalFiles();
    // Apaga os dados locais deste navegador; continuam seguros no Supabase.
    await db.disconnectAndClear();
    // Encerra a sessão só DESTE aparelho (o celular continua logado). Com internet, avisa o servidor
    // (com limite de tempo). Offline, o supabase-js tentaria renovar o token expirado antes de sair
    // e ficaria preso, então a sessão local é removida direto.
    if (navigator.onLine) {
      await Promise.race([
        connector.client.auth.signOut({ scope: 'local' }).catch(() => {}),
        new Promise((resolve) => setTimeout(resolve, SIGNOUT_TIMEOUT_MS)),
      ]);
    }
    clearStoredSession();
    // Recarregar descarta qualquer renovação de token em andamento, que poderia te logar de volta.
    window.location.reload();
  }

  if (!ready) return null;
  if (!userId) return <Login />;

  return (
    <div className="app">
      <header className="no-print">
        {view === 'tarefas' && (
          <button
            className="ghost icon-btn"
            onClick={toggleSidebar}
            aria-label={collapsed ? 'Mostrar pastas' : 'Recolher pastas'}
            title={collapsed ? 'Mostrar pastas' : 'Recolher pastas'}
          >
            {collapsed ? '☰' : '«'}
          </button>
        )}
        <h1>Tarefas</h1>
        <nav className="views no-print">
          <button className={view === 'tarefas' ? '' : 'ghost'} onClick={() => setView('tarefas')}>
            Tarefas
          </button>
          <button className={view === 'relatorio' ? '' : 'ghost'} onClick={() => setView('relatorio')}>
            Relatórios
          </button>
        </nav>
        <form className="new-task-bar no-print" onSubmit={startNewTask}>
          <input placeholder="Nova tarefa…" value={newTitle} onChange={(e) => setNewTitle(e.target.value)} aria-label="Título da nova tarefa" />
          <button>Adicionar</button>
        </form>
        <SyncStatus />
        <button className="ghost icon-btn" onClick={cycleTheme} aria-label="Alternar tema claro/escuro" title="Alternar tema claro/escuro">
          {document.documentElement.getAttribute('data-theme') === 'dark' ||
          (theme === 'auto' && window.matchMedia('(prefers-color-scheme: dark)').matches)
            ? '☀'
            : '☾'}
        </button>
        <button className="ghost" onClick={logout}>
          Sair
        </button>
      </header>
      {view === 'tarefas' ? (
        <div className={`layout${collapsed ? ' collapsed' : ''}${panel ? ' with-panel' : ''}`}>
          <Folders selected={folder} onSelect={setFolder} collapsed={collapsed} />
          <Tasks
            folder={folder}
            selectedId={panel?.taskId ?? null}
            onOpen={(id, mode) => setPanel({ taskId: id, draft: null, mode })}
            onDeleted={(id) => setPanel((p) => (p?.taskId === id ? null : p))}
          />
          {panel && (
            <TaskPanel
              taskId={panel.taskId}
              draft={panel.draft}
              mode={panel.mode}
              onMode={(mode) => setPanel((p) => (p ? { ...p, mode } : p))}
              onClose={() => setPanel(null)}
              onCreated={(id) => setPanel({ taskId: id, draft: null, mode: 'view' })}
            />
          )}
        </div>
      ) : (
        <Report />
      )}
    </div>
  );
}
