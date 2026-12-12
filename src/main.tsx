import { Capacitor } from "@capacitor/core";
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { PowerSyncContext } from "@powersync/react";
import { db } from "./lib/powersync-db";
import App from "./App";
import UpdatePrompt from "./components/UpdatePrompt";
import "./styles.css";
import { applySettings, getSettings } from "./lib/theme";

applySettings(getSettings(), false);
// Só no site: cabeçalho fixo e rolagem própria em cada coluna (ver styles.css).
if (!Capacitor.isNativePlatform())
  document.documentElement.classList.add("web-fixed");
else document.documentElement.classList.add("native-app");

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <PowerSyncContext.Provider value={db}>
      <App />
      <UpdatePrompt />
    </PowerSyncContext.Provider>
  </StrictMode>,
);
