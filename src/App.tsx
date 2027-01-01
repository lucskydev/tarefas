import { useCallback, useEffect, useRef, useState } from "react";
import { connector, db, startSync } from "./lib/powersync-db";
import { clearStoredSession, readStoredUserId } from "./lib/connector";
import Login from "./components/Login";
import Folders, {
  isFolderId,
  type FolderSelection,
} from "./components/Folders";
import Trash from "./components/Trash";
import Tasks from "./components/Tasks";
import TaskPanel, { type NewDraft } from "./components/TaskPanel";
import SyncStatus from "./components/SyncStatus";
import BackupButton from "./components/BackupButton";
import RestoreButton from "./components/RestoreButton";
import Report from "./components/Report";
import CalendarPanel from "./components/CalendarPanel";
import { rollRecurringEvents } from "./lib/tasks";
import { isNative } from "./lib/native-files";
import SettingsDialog from "./components/SettingsDialog";
import { clearWidget, startWidgetSync } from "./lib/widget-sync";
import { clearLocalFiles, pendingFileIds, startUploader } from "./lib/files";
import {
  IcoMenu,
  IcoCollapse,
  IcoPlus,
  IcoReport,
  IcoSettings,
  IcoDone,
  IcoTrash,
  IcoLogout,
} from "./components/icons";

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
      new Promise<"timeout">((resolve) =>
        setTimeout(() => resolve("timeout"), SESSION_CHECK_TIMEOUT_MS),
      ),
    ]);
    if (result === "timeout") return stored;
    if (result.data.session) return result.data.session.user.id;
    return result.error?.name === "AuthRetryableFetchError" ? stored : null;
  } catch {
    return stored;
  }
}

export default function App() {
  const [userId, setUserId] = useState<string | null>(null);
  const [ready, setReady] = useState(false);
  const [folder, setFolder] = useState<FolderSelection>("next");
  const [showSettings, setShowSettings] = useState(false);
  // Calendário de fundo: só em tela larga e no site (não no app Android).
  const [wide, setWide] = useState(
    () => window.matchMedia("(min-width: 1100px)").matches,
  );
  useEffect(() => {
    const mq = window.matchMedia("(min-width: 1100px)");
    const on = () => setWide(mq.matches);
    mq.addEventListener("change", on);
    return () => mq.removeEventListener("change", on);
  }, []);
  const showCalendar = wide && !isNative;
  const [collapsed, setCollapsed] = useState<boolean>(() => {
    try {
      const v = localStorage.getItem("tsk-sidebar");
      return v === null ? window.innerWidth <= 700 : v === "1";
    } catch {
      return false;
    }
  });
  const [panel, setPanel] = useState<{
    taskId: string | null;
    draft: NewDraft | null;
  } | null>(null);
  const [search, setSearch] = useState("");
  const [showReport, setShowReport] = useState(false);
  const dirtyRef = useRef(false);
  const setDirty = useCallback((d: boolean) => {
    dirtyRef.current = d;
  }, []);
  // Antes de trocar/fechar o painel, confirma se há alterações não salvas.
  // Sem alterações: o painel atual fecha e o novo abre. Com alterações: avisa e mantém o painel aberto até salvar.
  const canLeavePanel = () => {
    if (!dirtyRef.current) return true;
    alert(
      "Há alterações não salvas no item aberto. Clique em Salvar (ou em Fechar para descartar) antes de abrir outro.",
    );
    return false;
  };

  // A sessão do Supabase fica guardada no navegador, então abre offline também.
  useEffect(() => {
    let alive = true;
    resolveUserId().then((id) => {
      if (!alive) return;
      setUserId(id);
      setReady(true);
    });
    // INITIAL_SESSION é ignorado de propósito: offline ele chega "sem sessão" e jogaria você no login.
    const { data: sub } = connector.client.auth.onAuthStateChange(
      (event, s) => {
        if (event === "SIGNED_OUT") setUserId(null);
        else if (event !== "INITIAL_SESSION" && s) setUserId(s.user.id);
      },
    );
    return () => {
      alive = false;
      sub.subscription.unsubscribe();
    };
  }, []);

  useEffect(() => {
    if (!userId) return;
    startSync().catch((e) =>
      console.error("Falha ao iniciar a sincronização", e),
    );
    const stopUploader = startUploader(); // envia anexos pendentes quando houver internet
    const aborted = new AbortController();
    rollRecurringEvents().catch(() => {});
    // Num aparelho recém-conectado os eventos só chegam depois da primeira sincronização.
    db.waitForFirstSync(aborted.signal)
      .then(async () => {
        if (!aborted.signal.aborted) await rollRecurringEvents();
      })
      .catch(() => {});
    const rollTimer = setInterval(
      () => rollRecurringEvents().catch(() => {}),
      3600_000,
    );
    const stopWidget = startWidgetSync(); // mantém o widget do Android atualizado
    return () => {
      stopUploader();
      stopWidget();
      clearInterval(rollTimer);
      aborted.abort();
    };
  }, [userId]);

  // A tarefa nova só é gravada ao clicar em Salvar no painel. O tipo padrão é Tarefa.
  // Dentro de uma pasta, o item nasce nessa pasta e com o tipo dela (pasta de notas -> nota);
  // nas listas Notas e Eventos, nasce já com esse tipo.
  async function startNewTask() {
    if (!canLeavePanel()) return;
    let isNote = folder === "notes";
    if (isFolderId(folder)) {
      const f = await db.getOptional<{ kind: string | null }>(
        "SELECT kind FROM tsk_folders WHERE id = ?",
        [folder],
      );
      isNote = f?.kind === "notas";
    }
    setPanel({
      taskId: null,
      draft: {
        title: "",
        isNote,
        isEvent: folder === "events",
        folderId: isFolderId(folder) ? folder : null,
      },
    });
  }

  function toggleSidebar() {
    const next = !collapsed;
    setCollapsed(next);
    try {
      localStorage.setItem("tsk-sidebar", next ? "1" : "0");
    } catch {
      /* ignora */
    }
  }

  async function logout() {
    // Sair apaga os dados locais: avisa se ainda há alterações que não chegaram ao servidor.
    const { count } = await db.getUploadQueueStats();
    const files = (await pendingFileIds()).size;
    if (count + files > 0) {
      const what = [
        count > 0 && `${count} alteração(ões)`,
        files > 0 && `${files} anexo(s)`,
      ]
        .filter(Boolean)
        .join(" e ");
      if (
        !confirm(
          `Ainda há ${what} não enviado(s) ao servidor. Serão PERDIDOS se você sair agora. Sair mesmo assim?`,
        )
      )
        return;
    }
    await clearLocalFiles();
    await clearWidget();
    // Apaga os dados locais deste navegador; continuam seguros no Supabase.
    await db.disconnectAndClear();
    // Encerra a sessão só DESTE aparelho (o celular continua logado). Com internet, avisa o servidor
    // (com limite de tempo). Offline, o supabase-js tentaria renovar o token expirado antes de sair
    // e ficaria preso, então a sessão local é removida direto.
    if (navigator.onLine) {
      await Promise.race([
        connector.client.auth.signOut({ scope: "local" }).catch(() => {}),
        new Promise((resolve) => setTimeout(resolve, SIGNOUT_TIMEOUT_MS)),
      ]);
    }
    clearStoredSession();
    // Recarregar descarta qualquer renovação de token em andamento, que poderia te logar de volta.
    window.location.reload();
  }

  // Altura do cabeçalho em variável CSS (no app, o painel de edição fica logo abaixo dele).
  useEffect(() => {
    const h = document.querySelector("header");
    if (!h) return;
    const set = () =>
      document.documentElement.style.setProperty(
        "--hdr-h",
        `${h.offsetHeight}px`,
      );
    set();
    const ro = new ResizeObserver(set);
    ro.observe(h);
    return () => ro.disconnect();
  }, [ready, userId]);

  if (!ready) return null;
  if (!userId) return <Login />;

  return (
    <div className="app">
      <header className="no-print">
        <button
          className="ghost icon-btn"
          onClick={toggleSidebar}
          aria-label={collapsed ? "Mostrar pastas" : "Recolher pastas"}
          title={collapsed ? "Mostrar pastas" : "Recolher pastas"}
        >
          {collapsed ? <IcoMenu /> : <IcoCollapse />}
        </button>
        <button
          className="icon-btn"
          onClick={startNewTask}
          aria-label="Nova tarefa ou nota"
          title="Nova tarefa ou nota"
        >
          <IcoPlus />
        </button>
        <input
          type="search"
          className="search-bar no-print"
          placeholder="Pesquisar…"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          onKeyDown={(e) => e.key === "Escape" && setSearch("")}
          aria-label="Pesquisar em tarefas e notas"
        />
        <SyncStatus />
        <button
          className={`ghost icon-btn ${folder === "done" ? "on" : ""}`}
          onClick={() => {
            setFolder("done");
            setSearch("");
          }}
          aria-label="Concluídas"
          title="Concluídas"
        >
          <IcoDone />
        </button>
        <button
          className={`ghost icon-btn ${folder === "trash" ? "on" : ""}`}
          onClick={() => {
            setFolder("trash");
            setSearch("");
          }}
          aria-label="Lixeira"
          title="Lixeira"
        >
          <IcoTrash />
        </button>
        <BackupButton />
        <RestoreButton />
        <button
          className="ghost icon-btn"
          onClick={() => setShowReport(true)}
          aria-label="Relatórios"
          title="Relatórios de tarefas concluídas"
        >
          <IcoReport />
        </button>
        <button
          className="ghost icon-btn"
          onClick={() => setShowSettings(true)}
          aria-label="Configurações"
          title="Configurações de aparência"
        >
          <IcoSettings />
        </button>
        <button
          className="ghost icon-btn"
          onClick={logout}
          aria-label="Sair"
          title="Sair"
        >
          <IcoLogout />
        </button>
      </header>
      <div
        className={`layout${collapsed ? " collapsed" : ""}${panel || showCalendar ? " with-panel" : ""}`}
      >
        <Folders
          selected={folder}
          onSelect={(f) => {
            setFolder(f);
            setSearch("");
          }}
          collapsed={collapsed}
        />
        {folder === "trash" && !search.trim() ? (
          <Trash />
        ) : (
          <Tasks
            folder={folder}
            search={search}
            selectedId={panel?.taskId ?? null}
            onOpen={(id) => {
              if (id === panel?.taskId || canLeavePanel())
                setPanel({ taskId: id, draft: null });
            }}
            onDeleted={(id) => setPanel((p) => (p?.taskId === id ? null : p))}
          />
        )}
        {panel && (
          <TaskPanel
            taskId={panel.taskId}
            draft={panel.draft}
            onClose={() => setPanel(null)}
            onSaved={(id) => setPanel({ taskId: id, draft: null })}
            onDirtyChange={setDirty}
          />
        )}
        {!panel && showCalendar && <CalendarPanel />}
      </div>
      {showSettings && (
        <SettingsDialog onClose={() => setShowSettings(false)} />
      )}
      {showReport && (
        <div className="overlay" onClick={() => setShowReport(false)}>
          <div
            className="card modal report-modal"
            onClick={(e) => e.stopPropagation()}
            role="dialog"
            aria-label="Relatórios"
          >
            <div className="inline no-print report-head">
              <strong>Relatórios</strong>
              <button
                className="ghost small"
                onClick={() => setShowReport(false)}
              >
                Fechar
              </button>
            </div>
            <Report />
          </div>
        </div>
      )}
    </div>
  );
}
