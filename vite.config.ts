import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import { VitePWA } from "vite-plugin-pwa";

// Para publicar no GitHub Pages, defina VITE_BASE=/nome-do-repositorio/ no build.
// Identificação da versão em execução (aparece em Configurações). No GitHub Actions: nº da execução e commit.
const buildDefines = {
  __APP_VERSION__: JSON.stringify(
    `1.0.${process.env.GITHUB_RUN_NUMBER ?? "dev"}`,
  ),
  __APP_COMMIT__: JSON.stringify((process.env.GITHUB_SHA ?? "").slice(0, 7)),
  __BUILD_DATE__: JSON.stringify(new Date().toISOString()),
};

export default defineConfig({
  define: buildDefines,
  base: process.env.VITE_BASE ?? "/",
  plugins: [
    react(),
    VitePWA({
      // No app Android (VITE_NATIVE=1) os arquivos já vão dentro do APK: sem service worker.
      disable: process.env.VITE_NATIVE === "1",
      // "prompt": o app avisa que há versão nova e você escolhe quando atualizar
      // (recarregar sozinho no meio de uma edição seria ruim num app de tarefas).
      registerType: "prompt",
      injectRegister: false, // o registro é feito por src/components/UpdatePrompt.tsx
      includeAssets: ["favicon-48.png", "apple-touch-icon.png"],
      manifest: {
        name: "Tarefas",
        short_name: "Tarefas",
        description:
          "Gerenciador pessoal de tarefas que funciona offline e sincroniza online.",
        lang: "pt-BR",
        display: "standalone",
        orientation: "any",
        theme_color: "#141414",
        background_color: "#141414",
        icons: [
          {
            src: "icon-192.png",
            sizes: "192x192",
            type: "image/png",
            purpose: "any",
          },
          {
            src: "icon-512.png",
            sizes: "512x512",
            type: "image/png",
            purpose: "any",
          },
          {
            src: "icon-maskable-512.png",
            sizes: "512x512",
            type: "image/png",
            purpose: "maskable",
          },
        ],
      },
      workbox: {
        // App + workers + SQLite WASM do PowerSync: tudo em cache para abrir sem rede.
        globPatterns: ["**/*.{js,css,html,wasm,png,svg,ico}"],
        // As variantes "mc-*" do SQLite só são usadas com criptografia do banco local
        // (que ainda não usamos). Se um dia ativarmos, remova esta linha.
        globIgnores: ["**/mc-*"],
        maximumFileSizeToCacheInBytes: 6 * 1024 * 1024, // os .wasm passam de 2 MB
        navigateFallback: "index.html",
        cleanupOutdatedCaches: true,
      },
    }),
  ],
  // O PowerSync usa SQLite em WASM e web workers: não pré-empacotar estes pacotes.
  optimizeDeps: {
    exclude: ["@journeyapps/wa-sqlite", "@powersync/web"],
    include: ["@powersync/web > js-logger"],
  },
  worker: { format: "es" },
});
