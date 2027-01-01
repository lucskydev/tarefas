# Auditoria do sistema — 2027-01-01

Escopo: código, app em execução (navegador, tamanhos de computador e celular, com dados fictícios), APK publicado, GitHub e Supabase.

## Encontrado e corrigido
- Widget não buscava dados do servidor e mostrava como "sincronização" a hora do redesenho → sincronização real com o app fechado.
- Tarefa recorrente duplicava ao reabrir ou concluir duas vezes → id da próxima calculado; reabrir desfaz a próxima intocada.
- Recorrência nos dias 29–31 perdia o dia após um mês curto → coluna `recur_day`.
- Pesquisa quase sem largura no celular e site mais largo que a tela no navegador do celular → cabeçalho em duas linhas.
- "Aplicar" (Localizações) cortado em janelas estreitas; relatório alargado por texto sem espaços; checklist desenhado como cartão; códigos Markdown crus na lista.
- Documentação contraditória → `SISTEMA.md` consolidado.

## Verificado sem problemas
- RLS nas tabelas `tsk_*`, bucket privado, replicação do PowerSync em dia, nenhum arquivo órfão, nenhum anexo ativo sem arquivo.
- APK publicado corresponde ao commit; `npm audit --omit=dev` sem vulnerabilidades.

## Pendências (decisão do dono)
1. Repositório público contém o keystore do APK e a senha: tornar privado ou mover para segredos do GitHub.
2. Supabase Auth: ativar a proteção contra senhas vazadas e confirmar que o cadastro público está desativado.
3. O advisor aponta `tsk_widget_tarefas` como função SECURITY DEFINER acessível por `anon`: é intencional (exige a chave do aparelho).
4. Avisos sobre funções `v2_*` pertencem a outro app do mesmo projeto.
5. Não testado: widget num celular real.
