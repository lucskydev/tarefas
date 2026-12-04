import { useRegisterSW } from "virtual:pwa-register/react";

const HOUR = 60 * 60 * 1000;

// Registra o service worker e mostra avisos discretos:
// - "pronto para uso offline" (primeira instalação)
// - "nova versão disponível" (você decide quando atualizar; os dados locais não se perdem).
export default function UpdatePrompt() {
  const {
    offlineReady: [offlineReady, setOfflineReady],
    needRefresh: [needRefresh, setNeedRefresh],
    updateServiceWorker,
  } = useRegisterSW({
    onRegisteredSW(_url, registration) {
      // Procura versão nova de hora em hora enquanto o app ficar aberto.
      if (registration)
        setInterval(() => void registration.update().catch(() => {}), HOUR);
    },
    onRegisterError(error) {
      console.error("Falha ao registrar o service worker", error);
    },
  });

  if (!offlineReady && !needRefresh) return null;

  const close = () => {
    setOfflineReady(false);
    setNeedRefresh(false);
  };

  return (
    <div className="toast no-print" role="status">
      <span>
        {needRefresh ? "Nova versão disponível." : "Pronto para uso offline."}
      </span>
      {needRefresh && (
        <button onClick={() => void updateServiceWorker(true)}>
          Atualizar
        </button>
      )}
      <button className="ghost small" onClick={close}>
        {needRefresh ? "Depois" : "OK"}
      </button>
    </div>
  );
}
