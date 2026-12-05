import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { PowerSyncContext } from "@powersync/react";
import { db } from "./lib/powersync-db";
import App from "./App";
import UpdatePrompt from "./components/UpdatePrompt";
import "./styles.css";
import { applySettings, getSettings } from "./lib/theme";

applySettings(getSettings(), false);

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <PowerSyncContext.Provider value={db}>
      <App />
      <UpdatePrompt />
    </PowerSyncContext.Provider>
  </StrictMode>,
);
