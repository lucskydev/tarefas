# Tarefas (web) — spike offline-first

React + Vite + TypeScript, PowerSync (banco local SQLite no navegador) e Supabase (Postgres + Auth).
Tabelas no Supabase (projeto "sistemas"): `tsk_folders`, `tsk_tasks`, `tsk_attachments`.

## Como rodar

1. Instale as dependências: `npm install`
2. Copie `.env.example` para `.env.local` e preencha:
   - `VITE_SUPABASE_URL` (já vem preenchida)
   - `VITE_SUPABASE_PUBLISHABLE_KEY` (Supabase → Project Settings → API Keys, começa com `sb_publishable_`)
   - `VITE_POWERSYNC_URL` (PowerSync Dashboard → botão **Connect**)
3. `npm run dev` e abra o endereço mostrado (normalmente http://localhost:5173)
4. Entre com o usuário que você criou no Supabase Auth.

## Roteiro de teste do spike

1. Crie uma pasta e uma tarefa. Confira no Supabase (Table Editor → `tsk_tasks`) que apareceu.
2. No navegador: DevTools → Network → marque **Offline**. O indicador deve mudar para "Offline".
3. Crie, conclua e apague tarefas offline. O indicador mostra quantas alterações estão pendentes.
4. Desmarque **Offline**. As pendências devem ir para o Supabase sozinhas.
5. Recarregue a página estando offline: o app deve abrir com os dados locais.
6. Abra o app em outro navegador, entre com o mesmo usuário e confira que os dados chegam.
7. Conclua uma tarefa recorrente: a próxima ocorrência deve ser criada com o prazo avançado.
8. Edite uma tarefa (✎) mudando pasta, prioridade e prazo; confira no Supabase.
9. Em **Relatórios**, escolha o ano, confira a lista, use "Imprimir / salvar PDF" e "Exportar CSV".
10. Abra uma tarefa (✎) → **Localização**: use "Usar minha posição" ou cole coordenadas; confira o link do mapa.
11. Em **Anexos**: adicione uma foto, um PDF e grave um recado de voz. Teste **offline**: o anexo aparece como
    "aguardando envio" e sobe sozinho quando a internet volta (confira no Supabase → Storage → `tsk-anexos`).
12. Em outro navegador, abra o mesmo anexo: ele é baixado uma vez e depois abre mesmo offline.
13. **PWA** (precisa de `npm run build && npm run preview`; o service worker não roda no `npm run dev`):
    abra o endereço do preview, espere o aviso "Pronto para uso offline", corte a rede (DevTools → Network → Offline)
    e recarregue: o app deve abrir já logado, com seus dados.
14. No Chrome/Edge, instale pelo ícone na barra de endereço (ou menu → "Instalar Tarefas"). No iPhone/iPad (Safari):
    Compartilhar → "Adicionar à Tela de Início".

## O que já funciona

- Login, pastas (planas), tarefas simples e recorrentes (mensal/semestral/anual), prazo opcional (com ou sem hora),
  prioridade (padrão normal), link, concluir/reabrir, **editar** (botão ✎), apagar (exclusão lógica).
- Indicador de rede/sincronização e fila de envio. O botão "Sair" avisa se há alterações ainda não enviadas.
- **Relatórios** de tarefas concluídas: período (atalhos de ano e mês), pasta, prioridade, agrupamento por pasta ou mês,
  impressão / salvar como PDF (pelo navegador) e exportação CSV (separador `;`, abre no Excel em português).

- **Localização** por tarefa (posição atual ou coordenadas coladas, com nome opcional e link para o mapa).
- **Anexos** (foto, PDF, recado de voz de até 5 min, máx. 25 MB cada): ficam guardados no navegador e sobem ao
  Supabase Storage (bucket privado `tsk-anexos`) em segundo plano, com nova tentativa se a conexão cair.
  Fotos são reduzidas (lado maior 1600 px) antes do envio.

- **PWA instalável**: manifesto e ícones, service worker que guarda o app e o SQLite (WASM) para abrir **sem rede**,
  aviso "Pronto para uso offline" e aviso "Nova versão disponível" (você escolhe quando atualizar; os dados locais
  não se perdem). Abre offline mesmo com o token de login já expirado: ele é renovado quando a rede volta.
  "Sair" encerra a sessão só deste aparelho (outros aparelhos continuam logados) e funciona offline.

## Ainda não implementado (próximas etapas)

Subpastas na interface, notificações de prazo, edição das fotos (girar/recortar).

## Publicar no GitHub Pages

O deploy é automático: cada `git push` na branch `main` roda `.github/workflows/deploy.yml`, que confere as
variáveis, faz `npm ci`, `npm run build` (inclui checagem de tipos) e publica a pasta `dist`.
O site fica em `https://<usuario>.github.io/<repositorio>/` (a base `/<repositorio>/` é calculada sozinha).

**Configuração única, no GitHub (Settings do repositório):**

1. **Pages** → *Build and deployment* → *Source*: **GitHub Actions**.
2. **Secrets and variables** → **Actions** → aba **Variables** → *New repository variable*:
   - `VITE_SUPABASE_PUBLISHABLE_KEY`: a chave `sb_publishable_…` do Supabase
   - `VITE_POWERSYNC_URL`: a URL da instância do PowerSync (painel → botão **Connect**)
   - (opcional) `VITE_SUPABASE_URL`: se omitida, usa a do projeto "sistemas"

   São valores públicos por desenho (acabam dentro do app); por isso são *Variables*, não *Secrets*.
3. Aba **Actions** → *Publicar no GitHub Pages* → **Run workflow** (ou faça um novo push).

Se faltar uma variável, o workflow falha logo no início dizendo qual é. Depois de corrigir, use *Re-run jobs*.

**Segurança do site público:** o código e o site são públicos, mas os dados só abrem com login e RLS. No Supabase,
confira em *Authentication → Sign In / Providers* que o cadastro de novos usuários está **desligado**
(vale para o projeto inteiro, inclusive outros apps que usem o mesmo projeto).

## Notas sobre o PWA

- O service worker só existe na build de produção (`npm run build`); no `npm run dev` o app funciona, mas sem cache offline.
- A primeira visita precisa de internet e baixa cerca de 4,6 MB (app + SQLite). Depois, tudo abre do cache.
- Instalação, microfone e geolocalização exigem HTTPS (o GitHub Pages já é) ou `localhost`.
- Ao publicar em subpasta do GitHub Pages, use `VITE_BASE=/nome-do-repositorio/` no build: o manifesto e o
  service worker acompanham essa base.
- Navegadores podem apagar os dados locais de sites que ficam muito tempo sem uso (o Safari faz isso com mais
  rigor). Instalar o app na tela inicial reduz o risco, e o que já foi sincronizado continua no Supabase.
- Se um dia ativar a criptografia do banco local, remova `globIgnores: ['**/mc-*']` em `vite.config.ts`:
  hoje as variantes criptografadas do SQLite ficam fora do cache para economizar espaço.
- Os ícones foram gerados por script (prancheta com marca de verificação); para trocar, substitua os PNGs em `public/`.
