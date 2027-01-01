# Tarefas — documentação completa do sistema

> Documento escrito para que qualquer pessoa ou IA entenda o sistema sem ler o código antes.
> Estado: 2027-01-01. Idioma da interface e dos comentários do código: português do Brasil.
> Arquivos relacionados: `docs/banco-de-dados.sql` (esquema do banco), `docs/AUDITORIA.md` (verificação de 2027-01-01), `README.md` (como rodar).

## 1. O que é

Gerenciador **pessoal (um único usuário)** de tarefas, eventos e notas que:
- funciona **offline** e sincroniza quando há internet (offline-first);
- roda como **site/PWA** (GitHub Pages) e como **app Android** (APK com o mesmo código web dentro de um WebView Capacitor) com **widget** "Tarefas", que sincroniza mesmo com o app fechado.

Dono/usuário: Luc (repositório GitHub `lucskydev/tarefas`; site `https://lucskydev.github.io/tarefas/`; APK em `https://github.com/lucskydev/tarefas/releases/tag/apk-latest`).

## 2. Arquitetura

```
Navegador / WebView Android (React + Vite + TS)
   │  lê e grava SEMPRE no banco local (SQLite/WASM via PowerSync)  ──► funciona offline
   │  fila de envio (CRUD) ──► conector ──► Supabase REST (supabase-js, respeita RLS)
   │  PowerSync Service  ◄── replicação lógica do Postgres ◄── Supabase Postgres
   │  arquivos (anexos): IndexedDB local ──► uploader ──► Supabase Storage (bucket privado tsk-anexos)
Widget Android (app fechado) ──► função SQL tsk_widget_tarefas, só leitura, com chave própria do aparelho
Login: Supabase Auth (e-mail/senha). O JWT do Supabase também autentica no PowerSync.
```

| Peça | Tecnologia | Observação |
|---|---|---|
| Front-end | React 19, Vite 8, TypeScript, `lucide-react` (ícones) | sem roteador: estado em `App.tsx` |
| Banco local | PowerSync (`@powersync/web`, wa-sqlite) | arquivo `tarefas.db`; `useQuery` reativo |
| Nuvem | Supabase (projeto "sistemas", **compartilhado com outros apps**) | Postgres + Auth + Storage |
| Sincronização | PowerSync Cloud, Sync Streams edition 3 (`sync-config.yaml`) | `auto_subscribe: true`; sincroniza todas as linhas do usuário, inclusive as com `deleted_at` |
| PWA | `vite-plugin-pwa` (service worker, `registerType: prompt`) | desativado no APK (`VITE_NATIVE=1`) |
| Android | Capacitor 8, plugins Java próprios | APK gerado pelo GitHub Actions |
| Publicação | GitHub Actions: `deploy.yml` (Pages) e `android.yml` (APK) | ambos rodam a cada push em `main` |

Variáveis de build (públicas por desenho; a proteção é login + RLS): `VITE_SUPABASE_URL`, `VITE_SUPABASE_PUBLISHABLE_KEY`, `VITE_POWERSYNC_URL`, `VITE_BASE`, `VITE_NATIVE`. No GitHub ficam em *Settings → Secrets and variables → Actions → Variables*.

### Sincronização (PowerSync + Supabase)
- Leitura: o PowerSync Service replica `tsk_folders`, `tsk_tasks`, `tsk_attachments` (publicação `powersync`, role `powersync_role` só com SELECT) para o SQLite do aparelho. No PowerSync Dashboard → Client Auth, o **audience do JWT precisa incluir `authenticated`**.
- Escrita: toda escrita é no SQLite local. O `uploadData` em `src/lib/connector.ts` envia a fila ao Supabase (`upsert` para PUT, `update` para PATCH, `delete` para DELETE). Booleanos 0/1 viram `true/false` (`BOOLEAN_COLUMNS = due_has_time, is_note, is_event`). Erros de dados/permissão (SQLSTATE 22xxx, 23xxx, 42501) descartam a operação para não travar a fila; erros de rede são repetidos.
- **Novas colunas** em tabelas já sincronizadas: criar no Postgres (migração) **e** em `src/lib/schema.ts` **e** (se for boolean) em `BOOLEAN_COLUMNS`; a sync config usa `SELECT *`, então não precisa mudar.
- O Sair (logout) apaga os dados locais e avisa se há alterações/arquivos ainda não enviados.

## 3. Modelo de dados (resumo; DDL completo em `docs/banco-de-dados.sql`)

- **tsk_folders**: `name`, `kind` (`tarefas`|`notas`), `icon` (chave do catálogo de ícones), `sort_order`, `parent_id` (sem UI), `color` (sem uso), `deleted_at`.
- **tsk_widget_tokens** (não sincronizada pelo PowerSync): `token_hash` (SHA-256 da chave), `user_id`, `created_at`, `last_used_at`. Ver seção 5.
- **tsk_tasks** guarda **três tipos** na mesma tabela:
  - **Tarefa**: `is_note=0, is_event=0`; tem prioridade (`baixa|normal|alta`), prazo opcional, recorrência opcional, conclui (`completed_at`).
  - **Nota**: `is_note=1`; sem prazo/prioridade/recorrência; `icon` opcional; nunca conclui.
  - **Evento**: `is_event=1`; **data obrigatória**, hora opcional (`due_has_time`); sem prioridade; recorrência opcional (aniversários, feriados). Não é concluído à mão: quando o dia passa, `rollRecurringEvents()` avança o recorrente para a próxima data ou preenche `completed_at` no que não repete.
  - Comuns: `title`, `description`, `folder_id`, `link` (legado: **sem campo na tela** desde 2026-12-29, os links vão na descrição; valor antigo é preservado ao salvar), localizações (`locations` JSON com todas; `latitude/longitude/location_label` espelham a primeira), `series_id`, `recur_day` (dia do mês escolhido originalmente na recorrência), `deleted_at`.
- **tsk_attachments**: `task_id`, `kind` (`foto|pdf|audio|arquivo`), `file_name`, `mime_type`, `size_bytes`, `duration_seconds`, `storage_path` (`<user_id>/<task_id>/<id>.<ext>`), `deleted_at`.
- Todas têm `user_id` (default `auth.uid()`), `created_at`, `updated_at` (trigger no servidor). Nas tabelas sincronizadas a descrição é texto puro com códigos Markdown (ver "Descrição"). RLS: cada usuário só acessa as próprias linhas.
- **Exclusão lógica**: apagar = preencher `deleted_at` (tarefa e anexos no **mesmo instante**; o par é comparado por `substr(deleted_at,1,19)` na restauração). Arquivos do Storage só são apagados em "Excluir definitivamente" (exige estar online).

### Datas (regra crítica — origem de um bug já corrigido)
- **Prazo sem hora** (`due_has_time=0`) é uma *data de calendário*: guardado como `AAAA-MM-DDT00:00:00.000Z` (meia-noite UTC) e **lido pelas partes UTC**. Assim todo fuso vê o mesmo dia. (Dados antigos criados no Brasil têm `03:00Z`; a leitura por UTC continua correta.)
- **Prazo com hora** (`due_has_time=1`) é um instante real, exibido no fuso do aparelho.
- Funções: `dueParts()`, `dueInfo()`, `localDateStr()` em `src/lib/due.ts`; `buildDueIso()`, `isoToLocalParts()`, `addMonths()` em `src/lib/tasks.ts`. **Nunca** use `new Date(iso).getDate()` para prazo sem hora.
- Consultas SQL comparam data de calendário com `date(t.due_at) <= ?` (parâmetro AAAA-MM-DD local) quando `due_has_time=0`, e instantes ISO quando `=1`.

## 4. Funcionalidades e regras de negócio

### Menu lateral (`components/Folders.tsx`), na ordem
Próximas Tarefas (padrão ao abrir) · Todas as tarefas · Sem pasta · Eventos · Notas · (divisória) · pastas de tarefas · pastas de notas. Pode ser **recolhido** (só ícones; pastas sem ícone mostram as 4 primeiras letras; preferência em `localStorage["tsk-sidebar"]`). Cada pasta tem tipo (tarefas/notas), contador "(n)" (pendentes em pasta de tarefas; total de notas em pasta de notas), botão de editar (nome, tipo, **ícone** escolhido do catálogo `FOLDER_ICONS`) e apagar (vai para a lixeira com tarefas e anexos). **Concluídas** e **Lixeira** ficam como ícones no cabeçalho.

### Cabeçalho (`App.tsx`)
Recolher menu · **＋ Novo** (tipo e pasta herdados do contexto: dentro de pasta de notas cria nota; nas listas Notas/Eventos cria o tipo correspondente) · **Pesquisa** (título e descrição, ignora acentos) · bolinha de sincronização (verde sincronizado, laranja sincronizando/conectando, vermelho erro/offline; clique mostra mensagem e pendências) · Concluídas · Lixeira · Backup (só web) · Restaurar (só web) · Relatórios (janela flutuante) · Configurações · Sair. Em telas ≤700 px os botões ocupam uma linha e a pesquisa a linha de baixo. No Android o cabeçalho é fixo (`html.native-app header`, sticky) e a altura dele vai para a variável CSS `--hdr-h` (medida em `App.tsx`), usada para posicionar o painel de edição.

### Listas (`components/Tasks.tsx`)
- **Próximas Tarefas**: tarefas pendentes **atrasadas (todas)**, de hoje e dos **próximos 2 dias**, depois as **sem data**; **eventos** de hoje até daqui a 2 dias, antes das tarefas do mesmo dia. Espaço de separação entre blocos: atrasadas | hoje | amanhã | dias seguintes | sem data.
- **Todas as tarefas**: todas as pendentes + eventos a partir de hoje; mesma ordenação; separação entre **cada dia**.
- **Eventos**: os de hoje em diante, por data (os passados viram concluídos). **Notas**: ordem alfabética (também dentro de pasta de notas). **Pasta**: itens da pasta. **Concluídas**: tarefas concluídas e eventos passados (mais recentes primeiro). **Sem pasta**: tarefas sem pasta.
- Linha compacta: caixa de concluir · título · ícones (link, local, anexos+contagem) · ícone de recorrência · prazo. Segunda linha só se houver descrição (apenas a 1ª linha útil, sem os códigos Markdown: `plainFirstLine`). Prazo: `Ontem` (vermelho), `Hoje` (azul), `Amanhã` (cinza), outras `dd/mm/aa` (vermelho se passou); com hora acrescenta `, HH:mm`.
- **Evento** é uma linha baixa circulada pela cor `--event` (configurável), sem caixa de concluir/prioridade; mostra o ícone de recorrência quando repete.
- Nota mostra seu ícone (escolhido ou o genérico).

### Calendário de fundo (`components/CalendarPanel.tsx`)
Só no **site em telas largas** (≥1100 px; não existe no Android nem em janelas estreitas). Na coluna direita, quando nenhum item está aberto, mostra **4 meses em grade 2 × 2** (anterior, atual, próximo e o seguinte) com um pontinho nos dias que têm evento (cor `--event`) e/ou tarefa pendente com data (cor de destaque); hoje fica destacado. Ao abrir um item, o painel de edição ocupa o lugar do calendário (fica "na frente"); ao fechar, o calendário volta.

### Painel de edição (`components/TaskPanel.tsx`)
Abre à direita (≥50% da largura; em tela pequena ocupa tudo). **Sempre editável**; botões **Salvar** (grava e mantém aberto; mostra "Tarefa/Nota/Evento salva(o)" por 3 s) e **Fechar** (pergunta se descarta quando há alterações). Tarefa nova só é gravada no primeiro Salvar. Abrir outro item com alterações não salvas → **aviso e bloqueio** (salvar ou fechar antes). Campos: título (mesma linha do rótulo), tipo (Tarefa/Nota/Evento), pasta, prioridade (só tarefa), recorrência (tarefa e evento), prazo/data com atalhos Hoje/Amanhã/Sem prazo (Sem prazo não existe para evento), hora opcional sempre em 24 h (`TimeField.tsx`), descrição, **várias localizações** (nome do local · usar minha posição · colar coordenadas · Aplicar), ícone (só nota), anexos. Calendário em padrão brasileiro (`DateField.tsx`). Nomes longos são cortados com "…" e nada ultrapassa a largura da janela.

### Descrição formatada (`components/DescriptionField.tsx`, `lib/markdown.ts`)
No painel a descrição aparece **sempre formatada**; o lápis abre uma janela por cima com a barra de formatação e o texto (Esc/Fechar volta; é preciso **Salvar** no painel para gravar). Códigos: `**negrito**`, `*itálico*`, `~~tachado~~`, `` `código` ``, `#`/`##`/`###` (tamanhos), `- ` e `1. ` (listas; 2 espaços = sublista), `- [ ]`/`- [x]` (checklist, só visual), `> ` (citação), `---` (linha), tabela (`| a | b |` + `|---|---|`), `[texto](https://…)`, endereços http(s) soltos viram links, `::centro `/`::direita ` no início da linha (alinhamento), emojis por um seletor. Atalhos: Ctrl+B, Ctrl+I, Tab/Shift+Tab (recuo), Enter continua a lista. Botão direito abre o mesmo menu no computador (Shift + direito = menu do navegador); no celular o toque longo usa o menu nativo. `renderMarkdown` escapa todo o HTML antes de formatar. Os relatórios mostram a descrição formatada; o CSV leva o texto original.

### Recorrência
Mensal/semestral/anual.
- **Tarefas**: ao **concluir**, cria-se a próxima (copia pasta, prioridade, descrição, localizações; anexos NÃO) com o mesmo `series_id`; a concluída permanece como histórico. O id da próxima é **calculado a partir do id da concluída** (`nextOccurrenceId`), então concluir duas vezes, ou em dois aparelhos sem internet, não duplica.
- **Reabrir** uma tarefa recorrente desfaz a próxima ocorrência, se ela ainda estiver intocada (sem edição, anexo ou conclusão); senão as duas ficam.
- **Eventos**: a própria linha avança para a próxima data quando o dia passa (`rollRecurringEvents`: ao abrir, após a primeira sincronização, a cada hora e ao salvar evento). A data anterior não é guardada.
- **Dia original** (`recur_day`): meses curtos usam o último dia, mas o dia escolhido volta depois (31/01 → 28/02 → 31/03). Só muda quando a data é alterada na edição.

### Anexos (`components/Attachments.tsx`, `lib/files.ts`, `lib/files-utils.ts`)
Tipos: **Imagem** (JPEG/PNG/WebP/GIF/HEIC→JPEG; reduzida para lado maior 1600 px), **PDF**, **voz** (gravada, até 5 min), **compactado** (zip, 7z, rar, tar, gz, tgz, bz2, xz, zst… `kind='arquivo'`, sem botão Ver), **colar imagem** da área de transferência (só web). Máx. 25 MB. Fluxo offline-first: blob em IndexedDB (`tarefas-files`) + linha em `tsk_attachments`; `startUploader()` sobe pendentes ao Storage com nova tentativa; ao abrir anexo de outro aparelho baixa uma vez e guarda em cache. No Android, PDFs e arquivos abrem/compartilham/salvam via plugin nativo `FileBridge`; fotos abrem num visualizador com zoom e salvar.

### Lixeira (`components/Trash.tsx`, `lib/trash.ts`)
Lista tarefas/notas/eventos apagados. **Restaurar** (volta tarefa, anexos apagados junto e a pasta, se também apagada) ou **Excluir definitivamente** (remove linhas e arquivos do Storage; exige internet).

### Relatórios (`components/Report.tsx`, `lib/report.ts`)
Janela flutuante. Dois relatórios: **Tarefas e eventos** (padrão; botões incluir/excluir *Concluídas*, *Não concluídas*, *Eventos*) e **Somente notas**. Filtros: período (padrão "Tudo"; atalhos ano atual/anterior/mês), pasta, prioridade, agrupar por pasta/mês/nenhum. Data de referência: conclusão (concluídas), prazo (não concluídas), dia do evento, última alteração (notas). Itens sem data só entram com período "Tudo". A coluna Data traz o dia da semana abreviado (`fmtRef`); não há coluna Prazo. Exporta **CSV** (`;`, BOM UTF-8, proteção contra injeção de fórmula) e **imprime/PDF** (CSS de impressão).

### Backup e restauração (só web)
`lib/backup.ts` gera um `.zip` no navegador: `backup.json` (pastas, tarefas, anexos), `index.html` legível e `anexos/` com os arquivos. `lib/restore.ts` restaura em modo **mesclar** (nunca apaga: recria o que falta, reativa o que está na lixeira, mantém o que já existe ativo). Colunas restauradas listadas em `FOLDER_COLS`/colunas de tarefas — **ao criar coluna nova, incluí-la ali**.

### Configurações de aparência (`components/SettingsDialog.tsx`, `lib/theme.ts`)
Somente tema escuro. Cores personalizáveis (digitando `R, G, B` ou `#rrggbb`, ou seletor): destaque, contornos, fundo da tela, fundo das janelas, fundo dos campos, cor dos eventos, texto. Fonte (8 pré-definidas + nome livre), estilo (normal/negrito/itálico), tamanho 11–20 px. Guardado em `localStorage["tsk-settings"]` **por aparelho** (não sincroniza). Padrões: destaque `#006482`, contornos `#505050`, tela `#141414`, janelas `#232323`, campos `#464646`, eventos `#c9892b`, texto `#ffffff`, tamanho 13. Aplicado por variáveis CSS (`--accent`, `--line`, `--bg`, `--card`, `--field`, `--event`, `--text`, `--ff`, `--fs`…). Todos os botões/campos têm a mesma altura (`--ctl-h: 26px`).

### Layout fixo no site e informações do sistema
- **Só no site (não no APK), em larguras >700 px**: classe `web-fixed` no `<html>` (`main.tsx`). Cabeçalho e calendário ficam fixos; menu lateral, lista e painel de edição rolam sozinhos, com barra de rolagem de 4 px. Em celular (largura estreita) a página rola normalmente.
- **Configurações** mostra, antes da personalização: **versão em execução** (`1.0.<nº da execução do GitHub Actions>`, commit e data de geração, injetados pelo Vite como `__APP_VERSION__`, `__APP_COMMIT__`, `__BUILD_DATE__`) e o **espaço usado no servidor só por este sistema** (dados das tabelas `tsk_*` + arquivos do bucket `tsk-anexos`), obtido pela função SQL `public.tsk_uso_armazenamento()` (SECURITY INVOKER, só `authenticated`; exige internet).

### Outros
Login por e-mail/senha (`Login.tsx`); abre offline mesmo com token expirado (`readStoredUserId`); `UpdatePrompt.tsx` avisa nova versão do PWA; ícones monocromáticos em `components/icons.tsx` (todos 18 px; catálogo `FOLDER_ICONS` usado por pastas e notas).

## 5. Android (`android/`, pacote `dev.lucsky.tarefas`)

- App Capacitor que embute `dist/` (build com `VITE_NATIVE=1`, sem service worker). **A interface é exatamente a do site**; as diferenças são: sem botões Backup/Restaurar e sem "Colar imagem"; anexos via ponte nativa.
- **Plugins Java**:
  - `FileBridgePlugin`: `viewFile`, `shareFile`, `saveToDownloads` (arquivos temporários em cache + `FileProvider`, ver `res/xml/file_paths.xml`).
  - `WidgetBridgePlugin.setTasks({json})`: guarda o JSON da lista e notifica o widget.
  - `TarefasWidgetProvider` + `TarefasWidgetService` (RemoteViews, lista rolável 3×3 redimensionável): título "Tarefas"; segue **a mesma regra da lista do site, incluindo eventos** (eventos de hoje até +2 dias, antes das tarefas do dia, com faixa laranja): atrasadas, hoje, próximos 2 dias e sem data (até 40), com cor por `tone` (vermelho atrasada, azul hoje), faixa de prioridade nas tarefas e respiro extra entre blocos (atrasadas | hoje | amanhã | seguintes | sem data). Layouts: `res/layout/widget_tarefas.xml`, `widget_item.xml` (RemoteViews **não aceita `View` simples** — usar `FrameLayout`). 
  - `WidgetData`: recebe **dados brutos** (título, prioridade, evento, recorrência e `y/m/d` ou, com hora, `ms`) e calcula "Hoje/Amanhã/Atrasada", filtro, ordem e blocos a cada desenho; por isso a virada do dia não depende do app.
  - `WidgetSync` + `WidgetSyncJob`: **sincronização com o app fechado**. Ver abaixo.
- **Como o widget recebe dados**:
  1. *App aberto*: `src/lib/widget-sync.ts` manda a lista a cada mudança no banco local ou no estado da sincronização.
  2. *App fechado*: `WidgetSyncJob` (JobScheduler, a cada **1 hora**, só com internet, sobrevive a reinício) e o botão **↻** chamam `POST /rest/v1/rpc/tsk_widget_tarefas`. O Android pode atrasar a tarefa periódica para economizar bateria.
  - **Chave do widget**: o app gera 32 bytes aleatórios, grava só o SHA-256 em `tsk_widget_tokens` e guarda a chave no aparelho (SharedPreferences). A função SQL (SECURITY DEFINER, executável por `anon`) devolve, para uma chave válida, apenas o que o widget mostra (pendentes até 21 dias à frente), nunca grava tarefas. Não usa a sessão de login porque o refresh token do Supabase é de uso único e o widget derrubaria o login do app. **Revogar**: apagar a linha em `tsk_widget_tokens` (sair do app já faz isso); o app cria outra ao ser aberto.
  - Com alterações locais ainda não enviadas (`pending`), o widget não busca no servidor, para não mostrar dados antigos.
  - **Cabeçalho do widget**: a hora é a da última sincronização **real** (`HH:mm`, ou `dd/MM HH:mm` se não for de hoje). ↻ laranja = sincronizando; vermelho + "falhou" = sem conexão/erro (mantém a lista); "abra o app" = sem chave ou há alterações que só o app pode enviar.
  - Alarmes (00:05 e a cada 4 h), mudança de data/hora/fuso e reinício apenas **redesenham**.
- `allowBackup="false"`: os dados vivem no servidor, e a chave do widget e a sessão não devem ir para o backup do Google.
- Permissões: internet, estado da rede, início com o aparelho (agenda do widget), localização, microfone, câmera.
- **Build**: `.github/workflows/android.yml` → `npm ci`, `npm run build` (com `VITE_NATIVE=1`), `npx cap sync android`, `./gradlew assembleDebug -PversionCode=<run_number> -PversionName=1.0.<run_number>`; publica `tarefas.apk` na release fixa **`apk-latest`**. APK assinado com a chave fixa `android/app/tarefas.keystore` (versionada; senha `tarefas-pessoal`) para atualizar por cima sem desinstalar. Instalar: baixar `tarefas.apk` no celular e abrir; depois abrir o app uma vez (com internet) para o widget receber a chave de sincronização.

## 6. Mapa do código (`src/`)

| Arquivo | Papel |
|---|---|
| `main.tsx` | aplica configurações de aparência e monta o React |
| `App.tsx` | estado global (pasta selecionada, painel, pesquisa, menu), cabeçalho, login/sync, `startNewTask`, `canLeavePanel` |
| `components/Folders.tsx` | menu lateral, criar/editar/apagar pasta, escolha de ícone |
| `components/Tasks.tsx` | listas (consultas SQL por visão, ordenação, blocos, linhas de tarefa/evento/nota) |
| `components/TaskPanel.tsx` | painel de edição (estado "sujo", salvar/fechar, locais) |
| `components/Attachments.tsx`, `PhotoViewer.tsx` | anexos, gravação de voz, visualizador de foto |
| `components/CalendarPanel.tsx` | calendário de fundo (tela larga, só web) |
| `components/Trash.tsx`, `Report.tsx`, `SettingsDialog.tsx`, `SyncStatus.tsx`, `Backup/RestoreButton.tsx`, `Login.tsx`, `DateField.tsx`, `UpdatePrompt.tsx`, `icons.tsx` | demais telas |
| `lib/schema.ts` | esquema SQLite local do PowerSync (espelha o Postgres) |
| `lib/powersync-db.ts`, `connector.ts` | banco, sync, upload ao Supabase, sessão offline |
| `lib/tasks.ts` | gravações: pastas, criar/editar/apagar/concluir, recorrência, locais (`parsePlaces`), eventos passados/recorrentes (`rollRecurringEvents`) |
| `lib/markdown.ts`, `components/DescriptionField.tsx`, `TimeField.tsx` | descrição formatada e hora em 24 h |
| `lib/due.ts` | regras de data/prazo (texto e cor) |
| `lib/files.ts`, `files-utils.ts`, `native-files.ts` | anexos, IndexedDB, uploader, ponte Android |
| `lib/trash.ts`, `backup.ts`, `restore.ts`, `report.ts`, `theme.ts`, `widget-sync.ts` | lixeira, backup, restauração, relatórios, aparência, widget |
| `styles.css` | todo o CSS (blocos acrescentados em ordem cronológica; regras posteriores sobrescrevem) |

## 7. Convenções para quem for alterar

1. **Antes de commitar**: `npx tsc --noEmit && npm run build` e conferir a saída. Um erro de tipo faz o deploy falhar (o site no ar não muda). Já ocorreu um push com erro por causa de `&&` encadeado após falha.
2. Push em `main` dispara site e APK (~1–4 min). Se um push não disparar, usar *Run workflow* (`workflow_dispatch`).
3. Mudança de esquema: migração no Supabase **+** `schema.ts` **+** `BOOLEAN_COLUMNS` (se boolean) **+** colunas de restauração **+** `docs/banco-de-dados.sql`.
4. Datas sem hora: sempre pelas funções de `due.ts`/`tasks.ts` (ver seção 3).
5. Tipo de item: `is_note`/`is_event`; consultas de "tarefa" usam `coalesce(is_note,0)=0 AND coalesce(is_event,0)=0`.
6. **Ordem de publicação com coluna nova**: aplicar a migração **antes** do push; sem a coluna no servidor, o envio das alterações fica travado.
7. Hooks do React em `App.tsx` ficam **antes** dos `return` antecipados (já causou tela preta após o login). Testar o login e a tela de celular antes do push.
8. Ao mudar funcionalidade, **editar a seção correspondente** deste documento (não acrescentar notas de atualização no fim).
9. Ícones: usar `components/icons.tsx` (tamanho padrão 18). Sem emojis na interface (exceção: widget e backup em HTML).
10. Commits terminam com as linhas `Co-Authored-By` e `Claude-Session` exigidas pelo ambiente.

## 8. Limitações conhecidas / ideias futuras
- Widget não permite concluir tarefas e pode atrasar a atualização automática em economia de bateria; sem notificações de prazo; subpastas e `color` existem só no banco; sem edição de fotos (girar/recortar).
- Configurações de aparência não sincronizam entre aparelhos.
- A restauração é só "mesclar" (não há "substituir tudo"); lixeira sem limpeza automática.
- Chave de assinatura do APK versionada no repositório (aceitável para uso pessoal; ideal: segredo do GitHub).
- Backup/restauração só no site.
