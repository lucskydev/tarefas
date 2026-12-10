-- ============================================================================
-- Banco de dados do app "Tarefas" (Supabase / Postgres) — estado em 2026-12-06.
-- Projeto Supabase: "sistemas" (ref rbplmhxdqkhioprcrrcs), COMPARTILHADO com outros apps
-- (tabelas/funções v2_*, decisoes-imagens etc. NÃO pertencem a este app e não devem ser tocadas).
-- Tudo deste app usa o prefixo tsk_ (tabelas) e o bucket tsk-anexos (Storage).
-- Este arquivo é a documentação executável do esquema; as mudanças reais foram feitas por migrações.
-- ============================================================================

create table public.tsk_folders (
  id          uuid primary key default gen_random_uuid(),
  user_id     uuid not null default auth.uid() references auth.users(id) on delete cascade,
  parent_id   uuid references public.tsk_folders(id) on delete cascade,   -- subpastas: existe no banco, sem UI
  name        text not null,
  kind        text not null default 'tarefas' check (kind in ('tarefas','notas')),
  color       text,                                                        -- reservado, sem UI
  icon        text,                                                        -- chave de FOLDER_ICONS (src/components/icons.tsx); null = padrão
  sort_order  integer not null default 0,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now(),                          -- carimbado pelo trigger tsk_set_updated_at
  deleted_at  timestamptz,                                                 -- exclusão lógica (lixeira)
  check (parent_id is null or parent_id <> id)
);

create table public.tsk_tasks (
  id             uuid primary key default gen_random_uuid(),
  user_id        uuid not null default auth.uid() references auth.users(id) on delete cascade,
  folder_id      uuid references public.tsk_folders(id) on delete set null,
  title          text not null,
  description    text,
  priority       text not null default 'normal' check (priority in ('baixa','normal','alta')),
  due_at         timestamptz,            -- prazo / data do evento. Ver "Datas" em SISTEMA.md (data sem hora = meia-noite UTC)
  due_has_time   boolean not null default false,
  due_tz         text,                   -- fuso do aparelho que gravou (informativo)
  completed_at   timestamptz,            -- preenchido ao concluir (tarefas). Notas e eventos não são concluídos
  recurrence     text check (recurrence is null or recurrence in ('mensal','semestral','anual')),
  series_id      uuid,                   -- liga as ocorrências de uma tarefa recorrente
  link           text,                   -- VÁRIOS links, um por linha
  latitude       double precision,       -- 1ª localização (compatibilidade); as demais em "locations"
  longitude      double precision,
  location_label text,
  locations      text,                   -- JSON: [{"lat":..,"lon":..,"label":".."}] (todas as localizações)
  is_note        boolean not null default false,   -- nota
  is_event       boolean not null default false,   -- evento (nunca ao mesmo tempo que nota)
  icon           text,                   -- ícone da NOTA (chave de FOLDER_ICONS)
  created_at     timestamptz not null default now(),
  updated_at     timestamptz not null default now(),
  deleted_at     timestamptz,
  check (due_at is not null or due_has_time = false),
  check ((latitude is null) = (longitude is null)),
  check (latitude  is null or (latitude  between -90  and 90)),
  check (longitude is null or (longitude between -180 and 180))
);

create table public.tsk_attachments (
  id               uuid primary key default gen_random_uuid(),
  user_id          uuid not null default auth.uid() references auth.users(id) on delete cascade,
  task_id          uuid not null references public.tsk_tasks(id) on delete cascade,
  kind             text not null check (kind in ('foto','pdf','audio','arquivo')),   -- 'arquivo' = zip/7z/rar/tar/gz...
  file_name        text,
  mime_type        text,
  size_bytes       bigint,
  duration_seconds integer,                 -- só áudio
  storage_path     text,                    -- <user_id>/<task_id>/<attachment_id>.<ext> no bucket tsk-anexos
  created_at       timestamptz not null default now(),
  updated_at       timestamptz not null default now(),
  deleted_at       timestamptz
);

-- Índices
create index tsk_folders_user_parent_idx on public.tsk_folders (user_id, parent_id);
create index tsk_tasks_user_folder_idx   on public.tsk_tasks (user_id, folder_id);
create index tsk_tasks_folder_idx        on public.tsk_tasks (folder_id);
create index tsk_tasks_series_idx        on public.tsk_tasks (series_id) where series_id is not null;
create index tsk_tasks_pending_due_idx   on public.tsk_tasks (user_id, due_at) where completed_at is null and deleted_at is null;
create index tsk_tasks_completed_idx     on public.tsk_tasks (user_id, completed_at) where completed_at is not null and deleted_at is null;
create index tsk_attachments_task_idx    on public.tsk_attachments (task_id);
create index tsk_attachments_user_idx    on public.tsk_attachments (user_id);

-- Triggers: BEFORE INSERT OR UPDATE em cada tabela -> tsk_set_updated_at() (carimba updated_at no servidor).
--   tsk_folders_updated_at, tsk_tasks_updated_at, tsk_attachments_updated_at

-- RLS: ligado nas 3 tabelas; um único policy "owner" (ALL) por tabela:
alter table public.tsk_folders     enable row level security;
alter table public.tsk_tasks       enable row level security;
alter table public.tsk_attachments enable row level security;
create policy tsk_folders_owner     on public.tsk_folders     for all using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
create policy tsk_tasks_owner       on public.tsk_tasks       for all using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
create policy tsk_attachments_owner on public.tsk_attachments for all using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));

-- Publicação lógica "powersync" (replicação para o PowerSync) contém: tsk_folders, tsk_tasks, tsk_attachments.
-- Role de replicação "powersync_role": SELECT apenas nessas 3 tabelas (ver powersync-role.sql na raiz).

-- Storage: bucket PRIVADO "tsk-anexos" (limite 25 MB por arquivo, sem restrição de tipo MIME).
-- Policies em storage.objects (select/insert/update/delete): o 1º segmento do caminho deve ser o auth.uid() do usuário:
--   bucket_id = 'tsk-anexos' and (storage.foldername(name))[1] = (select auth.uid())::text

-- Função de uso de espaço (Configurações): SECURITY INVOKER, executável só por "authenticated".
--   public.tsk_uso_armazenamento() -> json {dados_bytes, arquivos_bytes, arquivos_qtd, itens}
--   dados_bytes = soma de pg_total_relation_size das 3 tabelas tsk_*; arquivos = objetos do bucket tsk-anexos (RLS do Storage).
