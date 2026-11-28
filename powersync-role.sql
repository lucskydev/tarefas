-- Execute no SQL Editor do Supabase (projeto "sistemas").
-- ANTES: troque a senha abaixo por uma senha longa e aleatória e guarde-a;
-- ela será informada no PowerSync Dashboard ao criar a conexão com o banco.

create role powersync_role with replication bypassrls login
  password 'TROQUE_POR_UMA_SENHA_LONGA_E_ALEATORIA';

-- Privilégio mínimo: este role ignora RLS, então só dou SELECT nas tabelas do
-- app de tarefas (NÃO use "on all tables", pois o projeto tem outros apps).
grant usage on schema public to powersync_role;
grant select on public.tsk_folders, public.tsk_tasks, public.tsk_attachments
  to powersync_role;

-- Se o Supabase recusar "replication" para um role customizado, use a
-- configuração guiada do próprio PowerSync Dashboard ("Set Up with Supabase"),
-- que cria o usuário de replicação. Nesse caso, se ela tentar criar a
-- publicação "powersync", ela já existe (só com as tabelas tsk_*).
