# Tarefas — documentação completa do sistema

> Documento escrito para que qualquer pessoa ou IA entenda o sistema sem ler o código antes.
> Estado: 2026-12-06. Idioma da interface e dos comentários do código: português do Brasil.
> Arquivos relacionados: `docs/banco-de-dados.sql` (esquema do banco), `docs/AUDITORIA.md` (verificação feita em 2026-12-06), `README.md` (como rodar).

## 1. O que é

Gerenciador **pessoal (um único usuário)** de tarefas, eventos e notas que:
- funciona **offline** e sincroniza quando há internet (offline-first);
- roda como **site/PWA** (GitHub Pages) e como **app Android** (APK com o mesmo código web dentro de um WebView Capacitor) com **widget** de "Próximas tarefas".

Dono/usuário: Luc (repositório GitHub `lucskydev/tarefas`; site `https://lucskydev.github.io/tarefas/`; APK em `https://github.com/lucskydev/tarefas/releases/tag/apk-latest`).

## 2. Arquitetura

```
Navegador / WebView Android (React + Vite + TS)
   │  lê e grava SEMPRE no banco local (SQLite/WASM via PowerSync)  ──► funciona offline
   │  fila de envio (CRUD) ──► conector ──► Supabase REST (supabase-js, respeita RLS)
   │  PowerSync Service  ◄── replicação lógica do Postgres ◄── Supabase Postgres
   │  arquivos (anexos): IndexedDB local ──► uploader ──► Supabase Storage (bucket privado tsk-anexos)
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
- **tsk_tasks** guarda **três tipos** na mesma tabela:
  - **Tarefa**: `is_note=0, is_event=0`; tem prioridade (`baixa|normal|alta`), prazo opcional, recorrência opcional, conclui (`completed_at`).
  - **Nota**: `is_note=1`; sem prazo/prioridade/recorrência; `icon` opcional; nunca conclui.
  - **Evento**: `is_event=1`; **data obrigatória**, hora opcional (`due_has_time`); sem prioridade/recorrência; nunca conclui.
  - Comuns: `title`, `description`, `folder_id`, `link` (vários links, **um por linha**), localizações (`locations` JSON com todas; `latitude/longitude/location_label` espelham a primeira), `series_id`, `deleted_at`.
- **tsk_attachments**: `task_id`, `kind` (`foto|pdf|audio|arquivo`), `file_name`, `mime_type`, `size_bytes`, `duration_seconds`, `storage_path` (`<user_id>/<task_id>/<id>.<ext>`), `deleted_at`.
- Todas têm `user_id` (default `auth.uid()`), `created_at`, `updated_at` (trigger no servidor). RLS: cada usuário só acessa as próprias linhas.
- **Exclusão lógica**: apagar = preencher `deleted_at` (tarefa e anexos no **mesmo instante**; o par é comparado por `substr(deleted_at,1,19)` na restauração). Arquivos do Storage só são apagados em "Excluir definitivamente" (exige estar online).

### Datas (regra crítica — origem de um bug já corrigido)
- **Prazo sem hora** (`due_has_time=0`) é uma *data de calendário*: guardado como `AAAA-MM-DDT00:00:00.000Z` (meia-noite UTC) e **lido pelas partes UTC**. Assim todo fuso vê o mesmo dia. (Dados antigos criados no Brasil têm `03:00Z`; a leitura por UTC continua correta.)
- **Prazo com hora** (`due_has_time=1`) é um instante real, exibido no fuso do aparelho.
- Funções: `dueParts()`, `dueInfo()`, `localDateStr()` em `src/lib/due.ts`; `buildDueIso()`, `isoToLocalParts()`, `addMonths()` em `src/lib/tasks.ts`. **Nunca** use `new Date(iso).getDate()` para prazo sem hora.
- Consultas SQL comparam data de calendário com `date(t.due_at) <= ?` (parâmetro AAAA-MM-DD local) quando `due_has_time=0`, e instantes ISO quando `=1`.

## 4. Funcionalidades e regras de negócio

### Menu lateral (`components/Folders.tsx`), na ordem
Próximas Tarefas (padrão ao abrir) · Todas as tarefas · Sem pasta · Eventos · Notas · (divisória) · pastas de tarefas · pastas de notas. Pode ser **recolhido** (só ícones; pastas sem ícone mostram as 4 primeiras letras; preferência em `localStorage["tsk-sidebar"]`). Cada pasta tem tipo (tarefas/notas), contador "(n)" (pendentes em pasta de tarefas; total de notas em pasta de notas), botão de editar (nome, tipo, **ícone** escolhido de 36 opções `FOLDER_ICONS`) e apagar (vai para a lixeira com tarefas e anexos). **Concluídas** e **Lixeira** ficam como ícones no cabeçalho.

### Cabeçalho (`App.tsx`)
Recolher menu · **＋ Novo** (tipo e pasta herdados do contexto: dentro de pasta de notas cria nota; nas listas Notas/Eventos cria o tipo correspondente) · **Pesquisa** (título e descrição, ignora acentos) · bolinha de sincronização (verde sincronizado, laranja sincronizando/conectando, vermelho erro/offline; clique mostra mensagem e pendências) · Concluídas · Lixeira · Backup (só web) · Restaurar (só web) · Relatórios (janela flutuante) · Configurações · Sair.

### Listas (`components/Tasks.tsx`)
- **Próximas Tarefas**: tarefas pendentes **atrasadas (todas)**, de hoje e dos **próximos 2 dias**, depois as **sem data**; **eventos** de hoje até daqui a 2 dias, antes das tarefas do mesmo dia. Espaço de separação entre blocos: atrasadas | hoje | amanhã | dias seguintes | sem data.
- **Todas as tarefas**: todas as pendentes + eventos a partir de hoje; mesma ordenação; separação entre **cada dia**.
- **Eventos**: todos (inclusive passados), por data. **Notas**: ordem alfabética (também dentro de pasta de notas). **Pasta**: itens da pasta. **Concluídas**: tarefas concluídas (mais recentes primeiro). **Sem pasta**: tarefas sem pasta.
- Linha compacta: caixa de concluir · título · ícones (link, local, anexos+contagem) · ícone de recorrência · prazo. Segunda linha só se houver descrição (apenas a 1ª linha dela). Prazo: `Ontem` (vermelho), `Hoje` (azul), `Amanhã` (cinza), outras `dd/mm/aa` (vermelho se passou); com hora acrescenta `, HH:mm`.
- **Evento** é uma linha baixa circulada pela cor `--event` (configurável), sem caixa de concluir/prioridade.
- Nota mostra seu ícone (escolhido ou o genérico).

### Calendário de fundo (`components/CalendarPanel.tsx`)
Só no **site em telas largas** (≥1100 px; não existe no Android nem em janelas estreitas). Na coluna direita, quando nenhum item está aberto, mostra o **mês atual e o seguinte** com um pontinho nos dias que têm evento (cor `--event`) e/ou tarefa pendente com data (cor de destaque); hoje fica destacado. Ao abrir um item, o painel de edição ocupa o lugar do calendário (fica "na frente"); ao fechar, o calendário volta.

### Painel de edição (`components/TaskPanel.tsx`)
Abre à direita (≥50% da largura; em tela pequena ocupa tudo). **Sempre editável**; botões **Salvar** (grava e mantém aberto; mostra "Tarefa/Nota/Evento salva(o)" por 3 s) e **Fechar** (pergunta se descarta quando há alterações). Tarefa nova só é gravada no primeiro Salvar. Abrir outro item com alterações não salvas → **aviso e bloqueio** (salvar ou fechar antes). Campos: título (mesma linha do rótulo), tipo (Tarefa/Nota/Evento), pasta, prioridade e recorrência (só tarefa), prazo/data com atalhos Hoje/Amanhã/Sem prazo (Sem prazo não existe para evento), hora opcional, descrição, **vários links** (lista + campo "novo link"), **várias localizações** (nome do local · usar minha posição · colar coordenadas · Aplicar), ícone (só nota), anexos. Calendário em padrão brasileiro (`DateField.tsx`).

### Recorrência
Mensal/semestral/anual. Ao **concluir** uma tarefa recorrente, cria-se a próxima (`addMonths`, preserva o dia ou usa o último dia do mês; copia pasta, prioridade, links, localizações, anexos NÃO) com mesmo `series_id`. A concluída permanece como histórico.

### Anexos (`components/Attachments.tsx`, `lib/files.ts`, `lib/files-utils.ts`)
Tipos: **Imagem** (JPEG/PNG/WebP/GIF/HEIC→JPEG; reduzida para lado maior 1600 px), **PDF**, **voz** (gravada, até 5 min), **compactado** (zip, 7z, rar, tar, gz, tgz, bz2, xz, zst… `kind='arquivo'`, sem botão Ver), **colar imagem** da área de transferência (só web). Máx. 25 MB. Fluxo offline-first: blob em IndexedDB (`tarefas-files`) + linha em `tsk_attachments`; `startUploader()` sobe pendentes ao Storage com nova tentativa; ao abrir anexo de outro aparelho baixa uma vez e guarda em cache. No Android, PDFs e arquivos abrem/compartilham/salvam via plugin nativo `FileBridge`; fotos abrem num visualizador com zoom e salvar.

### Lixeira (`components/Trash.tsx`, `lib/trash.ts`)
Lista tarefas/notas/eventos apagados. **Restaurar** (volta tarefa, anexos apagados junto e a pasta, se também apagada) ou **Excluir definitivamente** (remove linhas e arquivos do Storage; exige internet).

### Relatórios (`components/Report.tsx`, `lib/report.ts`)
Janela flutuante. Dois relatórios: **Tarefas e eventos** (padrão; botões incluir/excluir *Concluídas*, *Não concluídas*, *Eventos*) e **Somente notas**. Filtros: período (padrão "Tudo"; atalhos ano atual/anterior/mês), pasta, prioridade, agrupar por pasta/mês/nenhum. Data de referência: conclusão (concluídas), prazo (não concluídas), dia do evento, última alteração (notas). Itens sem data só entram com período "Tudo". Exporta **CSV** (`;`, BOM UTF-8, proteção contra injeção de fórmula) e **imprime/PDF** (CSS de impressão).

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
  - `TarefasWidgetProvider` + `TarefasWidgetService` (RemoteViews, lista rolável 3×3 redimensionável): mostra "Próximas tarefas" **com a mesma regra da lista do site, incluindo eventos** (eventos de hoje até +2 dias, antes das tarefas do dia, com faixa laranja): atrasadas, hoje, próximos 2 dias e sem data (até 40), com cor por `tone` (vermelho atrasada, azul hoje), faixa de prioridade nas tarefas e respiro extra entre blocos (atrasadas | hoje | amanhã | seguintes | sem data). Layouts: `res/layout/widget_tarefas.xml`, `widget_item.xml` (RemoteViews **não aceita `View` simples** — usar `FrameLayout`). Quem alimenta: `src/lib/widget-sync.ts` (reage a mudanças do banco; `clearWidget()` ao sair).
- Permissões: internet, estado da rede, localização, microfone, câmera.
- **Build**: `.github/workflows/android.yml` → `npm ci`, `npm run build` (com `VITE_NATIVE=1`), `npx cap sync android`, `./gradlew assembleDebug -PversionCode=<run_number> -PversionName=1.0.<run_number>`; publica `tarefas.apk` na release fixa **`apk-latest`**. APK assinado com a chave fixa `android/app/tarefas.keystore` (versionada; senha `tarefas-pessoal`) para atualizar por cima sem desinstalar. Instalar: baixar `tarefas.apk` no celular e abrir; depois abrir o app uma vez para o widget atualizar.

## 6. Mapa do código (`src/`)

| Arquivo | Papel |
|---|---|
| `main.tsx` | aplica configurações de aparência e monta o React |
| `App.tsx` | estado global (pasta selecionada, painel, pesquisa, menu), cabeçalho, login/sync, `startNewTask`, `canLeavePanel` |
| `components/Folders.tsx` | menu lateral, criar/editar/apagar pasta, escolha de ícone |
| `components/Tasks.tsx` | listas (consultas SQL por visão, ordenação, blocos, linhas de tarefa/evento/nota) |
| `components/TaskPanel.tsx` | painel de edição (estado "sujo", salvar/fechar, links, locais) |
| `components/Attachments.tsx`, `PhotoViewer.tsx` | anexos, gravação de voz, visualizador de foto |
| `components/CalendarPanel.tsx` | calendário de fundo (tela larga, só web) |
| `components/Trash.tsx`, `Report.tsx`, `SettingsDialog.tsx`, `SyncStatus.tsx`, `Backup/RestoreButton.tsx`, `Login.tsx`, `DateField.tsx`, `UpdatePrompt.tsx`, `icons.tsx` | demais telas |
| `lib/schema.ts` | esquema SQLite local do PowerSync (espelha o Postgres) |
| `lib/powersync-db.ts`, `connector.ts` | banco, sync, upload ao Supabase, sessão offline |
| `lib/tasks.ts` | gravações: pastas, criar/editar/apagar/concluir, recorrência, links e locais (`parseLinks`, `parsePlaces`) |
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
6. Ícones: usar `components/icons.tsx` (tamanho padrão 18). Sem emojis na interface (exceção: widget e backup em HTML).
7. Commits terminam com as linhas `Co-Authored-By` e `Claude-Session` exigidas pelo ambiente.

## 8. Limitações conhecidas / ideias futuras
- Widget não permite concluir tarefas; sem notificações de prazo; subpastas e `color` existem só no banco; sem edição de fotos (girar/recortar).
- Configurações de aparência não sincronizam entre aparelhos.
- A restauração é só "mesclar" (não há "substituir tudo"); lixeira sem limpeza automática.
- Chave de assinatura do APK versionada no repositório (aceitável para uso pessoal; ideal: segredo do GitHub).
- Backup/restauração só no site.

## Atualização: calendário, hora 24h e formatação da descrição
- Calendário (site, telas largas): 4 meses (anterior, atual, próximo e o seguinte), em grade de 2 colunas.
- Hora no painel de edição: `TimeField` (selects 00–23 / 00–59), sempre 24h.
- Descrição (tarefas, eventos, notas): `DescriptionField` com botões, Ctrl+B, Tab/Shift+Tab em listas, Enter continua lista, menu do botão direito (Shift+direito = menu do navegador) e prévia. Texto guardado em Markdown simples (`**negrito**`, `- item`, `1. item`, recuo de 2 espaços, `---`, `# título`). Renderização segura em `src/lib/markdown.ts`; a lista mostra a 1ª linha sem marcadores (`plainFirstLine`).

## Atualização: calendário 2x2 e mais formatação
- Calendário: 4 meses em grade 2 x 2 ocupando a largura da janela.
- Descrição: além de negrito/lista/recuo/linha, agora itálico (`*x*`, Ctrl+I), tachado (`~~x~~`), código (`` `x` ``), citação (`> `), lista numerada, `- [ ]`/`- [x]` (tarefas), tabela (`| a | b |` + linha `|---|---|`), link `[texto](https://…)` e tamanhos (`#`, `##`, `###`). Seletor "Tamanho" na barra e no menu do botão direito.
- Recuo: linhas comuns (fora de listas) com espaços no início agora aparecem recuadas na visualização; Tab/Shift+Tab recuam/desrecuam qualquer linha.

## Atualização: eventos recorrentes, dia da semana no relatório, prévia da descrição
- Eventos aceitam recorrência (mensal/semestral/anual), p.ex. aniversários e feriados. Como evento não é concluído, `rollRecurringEvents()` (`lib/tasks.ts`, roda ao abrir e a cada hora) avança a data do evento para a próxima ocorrência quando o dia já passou (a data original não é guardada).
- Relatório de tarefas/eventos (e CSV): data seguida do dia da semana abreviado (`fmtDue`).
- Prévia da descrição: marcadores/numeração de listas e linha horizontal corrigidos (o CSS global `ul{list-style:none}` os escondia).

## Atualização: descrição em modo visualização
- No painel de edição, a Descrição é sempre exibida formatada; o botão de lápis abre uma janela sobre as demais (`DescriptionField.tsx`) com a barra de formatação, alinhamento, emojis e o textarea. Esc/Fechar volta à visualização.
- Alinhamento: prefixo de linha `::centro ` ou `::direita ` (esquerda = sem prefixo), tratado em `lib/markdown.ts`.
- Relatórios mostram a descrição formatada (`renderMarkdown`); CSV continua com o texto cru.

## Atualização: widget com atualização automática; relatório; recorrência em eventos
- Widget: o app agora envia ao widget **dados brutos** (título, prioridade, evento, recorrência, ano/mês/dia e hora) de tudo até 20 dias à frente (`widget-sync.ts`). O cálculo de "Hoje/Amanhã/Atrasada", filtro (tarefas: atrasadas até +2 dias e sem data; eventos: hoje até +2 dias), ordenação e blocos é feito em Java (`WidgetData.java`) a cada desenho do widget. Atualização sem abrir o app: `updatePeriodMillis` = 4 h, alarme inexato (virada do dia 00:05 ou 4 h, o que vier antes, em `TarefasWidgetProvider.scheduleAlarms`) e receptores de DATE_CHANGED/TIME_SET/TIMEZONE_CHANGED/BOOT_COMPLETED.
- Relatório: coluna "Prazo" removida; a coluna Data traz o dia da semana abreviado (`fmtRef`). CSV também.
- Lista: eventos recorrentes mostram o ícone de recorrência.

## Atualização: eventos passados, Android
- Evento cujo dia já passou (e não é recorrente) é marcado como concluído por `rollRecurringEvents()` (`completed_at` = fim do dia do evento): sai das listas (Eventos, Próximas, Todas, widget) e aparece em **Concluídas**, junto com as tarefas. Se a data for movida para hoje/futuro, volta às listas. Recorrentes continuam avançando para a próxima ocorrência.
- Android: cabeçalho fixo (`html.native-app header` sticky); na descrição o menu próprio do botão direito não é usado no celular (toque longo abre o menu nativo copiar/recortar/colar; a formatação fica na janela de edição); o widget tem o botão ↻ ao lado do contador: abre o app (que sincroniza e reenvia os dados ao widget).

## Atualização: painel no celular e botão do widget
- Android: o cabeçalho é fixo (sticky), então o painel de edição (tela cheia em ≤700 px) começa abaixo dele (`--hdr-h`, medida em `App.tsx`); antes o cabeçalho cobria Salvar/Fechar. Painel mais compacto no celular (Tipo|Pasta e Prioridade|Recorrência em 2 colunas, localização em 2 linhas).
- Widget: o botão ↻ não abre mais o app; apenas redesenha o widget com os dados já guardados no aparelho (a sincronização com o servidor só ocorre com o app aberto).

## Atualização: links, ícones de pastas, widget
- Links no painel: uma linha por link, endereço cortado com "…", botões Remover/Adicionar sempre visíveis (classe `nowrap`).
- Catálogo `FOLDER_ICONS` ampliado (agenda, datas especiais, aniversário, pessoal, memória, facilidades, profissional, temporário, prazos, checklist, senhas, e-mail, internet, música, filmes, metas, energia). Pastas Agenda, Datas especiais, Memória, Profissional, Temp e Facilidades receberam ícones novos (banco).
- Widget: título "Tarefas"; hora da última atualização (dd/MM HH:mm; só HH:mm se for hoje) ao lado do contador; o botão ↻ fica laranja e mostra "sincronizando…" por ~1,5 s enquanto atualiza (`ACTION_SYNC` em `TarefasWidgetProvider`). A atualização é local (dados já no aparelho); o app também marca a hora quando reenvia os dados.

## Atualização: janela de edição sem Links e alinhada
- Removida a seção "Links" do painel de edição (links agora vão na descrição, que transforma endereços em links clicáveis). A coluna `link` continua no banco e nos relatórios/backup; o valor existente é preservado ao salvar.
- Todos os blocos do painel agora têm a mesma largura do bloco de Anexos (o `fieldset.fields` herdava padding de 10 px).
- Anti-extrapolação: nomes de anexo longos são cortados com "…" (botões Ver/Baixar/Remover sempre visíveis), campos com `max-width:100%`, tabelas da prévia com rolagem horizontal.
