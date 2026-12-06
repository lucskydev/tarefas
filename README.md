# Tarefas

Gerenciador pessoal de **tarefas, eventos e notas** que funciona offline e sincroniza online.
Site/PWA (GitHub Pages) + app Android (APK) com widget. React + Vite + TypeScript, PowerSync, Supabase, Capacitor.

- **Documentação completa (arquitetura, banco, regras, Android, convenções): [`docs/SISTEMA.md`](docs/SISTEMA.md)**
- Esquema do banco: [`docs/banco-de-dados.sql`](docs/banco-de-dados.sql)
- Auditoria de 2026-12-06: [`docs/AUDITORIA.md`](docs/AUDITORIA.md)
- Sincronização: [`sync-config.yaml`](sync-config.yaml) · role de replicação: [`powersync-role.sql`](powersync-role.sql)

## Rodar localmente
1. `npm install`
2. Copie `.env.example` para `.env.local` e preencha `VITE_SUPABASE_PUBLISHABLE_KEY` e `VITE_POWERSYNC_URL`.
3. `npm run dev` (http://localhost:5173) e entre com o usuário do Supabase Auth.
4. Antes de publicar: `npx tsc --noEmit && npm run build`.

## Publicar
Push em `main` => GitHub Actions publica o site (Pages) e gera o APK (release `apk-latest`).
Variáveis do repositório necessárias: `VITE_SUPABASE_PUBLISHABLE_KEY`, `VITE_POWERSYNC_URL` (e opcional `VITE_SUPABASE_URL`).
