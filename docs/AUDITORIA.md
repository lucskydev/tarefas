# Auditoria do sistema — 2026-12-06

Escopo: web (código, build, dependências), app Android (configuração, plugins, workflows) e banco (Supabase).

## Resultado resumido
Sem falhas críticas. Dados íntegros. Itens de atenção listados abaixo; duas correções pequenas foram aplicadas na própria auditoria.

## Web
- `tsc --noEmit` e `vite build` **sem erros**; `npm audit --omit=dev`: **0 vulnerabilidades**.
- Sem `TODO/FIXME` nem `console.log` soltos no código.
- Corrigido: README estava desatualizado ("spike"); reescrito e criada esta documentação.
- Corrigido: cores de fundo do PWA/app (`background_color`/`theme_color` e `backgroundColor` do Capacitor) ainda eram claras → piscada branca ao abrir; agora `#141414`.

## Android
- Manifesto coerente: widget (`BIND_REMOTEVIEWS`), `FileProvider` não exportado, permissões compatíveis com os recursos (localização, microfone, câmera).
- Corrigido: a janela do widget (`widget-sync.ts`) ainda mostrava só até amanhã; agora igual a "Próximas Tarefas" (atrasadas + hoje + próximos 2 dias + sem data).
- Observação: widget lista só tarefas (não eventos) — decisão de projeto, ver `SISTEMA.md`.
- Atenção (baixo risco, uso pessoal): keystore e senhas de assinatura estão no repositório; `android:allowBackup="true"`; APK é build *debug* assinado com a chave fixa.
- Workflows `deploy.yml` e `android.yml`: validam as variáveis do repositório antes de compilar; `concurrency` evita execuções sobrepostas.

## Banco de dados (projeto Supabase "sistemas")
- 3 tabelas `tsk_*`, RLS **ligado** com policy `owner` por tabela (`user_id = auth.uid()`); Storage `tsk-anexos` **privado**, policies por pasta do usuário; `powersync_role` com SELECT mínimo.
- Restrições (CHECK/FK) e índices adequados às consultas; triggers `updated_at` presentes.
- Contagens: 92 itens (71 tarefas, 19 notas, 2 eventos; 0 na lixeira), 18 pastas, 43 anexos (≈15 MB), 42 arquivos no Storage.
- Integridade: 0 arquivos sem registro; 0 tarefas em pasta apagada; 0 anexos ativos de item apagado; 0 evento+nota; 0 evento sem data; 0 nota com prazo.
- 1 registro de anexo **já apagado** (soft delete) sem arquivo no Storage — normal (arquivo foi removido ao excluir o anexo); sem ação necessária.
- 3 tarefas com prazo sem hora gravado como `03:00Z` (criadas no celular antes da correção de fuso) — exibem o dia correto pela leitura em UTC; sem ação necessária.
- Advisors de segurança (projeto inteiro): (a) 8 funções `SECURITY DEFINER` `v2_*` executáveis por usuários logados — **pertencem a outro app** do mesmo projeto, não ao Tarefas; (b) **proteção contra senhas vazadas desativada** no Auth — recomenda-se ativar (Authentication → Providers/Password security).

## Recomendações
1. Ativar a proteção contra senhas vazadas no Supabase Auth.
2. (Opcional) mover a senha/keystore do APK para segredos do GitHub.
3. (Opcional) separar o Tarefas em um projeto Supabase próprio, para isolar do outro app.
