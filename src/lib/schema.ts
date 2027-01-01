// Esquema LOCAL (SQLite) do PowerSync. Os nomes das tabelas devem ser idênticos
// aos do Postgres. A coluna "id" (texto/UUID) é implícita no PowerSync.
//
// Mapeamento de tipos no SQLite do cliente:
//   uuid / text / timestamptz -> column.text   (datas chegam em ISO 8601, UTC)
//   boolean                   -> column.integer (0 ou 1)
//   integer / bigint          -> column.integer
//   double precision          -> column.real
//
// user_id fica de fora de propósito: o Postgres preenche com auth.uid() e o
// RLS garante o dono. updated_at é carimbado pelo servidor (somente leitura aqui).

import { column, Schema, Table } from "@powersync/web";

const tsk_folders = new Table(
  {
    parent_id: column.text,
    name: column.text,
    kind: column.text, // 'tarefas' | 'notas'
    color: column.text,
    icon: column.text, // chave do ícone escolhido (ver components/icons.tsx)
    sort_order: column.integer,
    created_at: column.text,
    updated_at: column.text,
    deleted_at: column.text,
  },
  { indexes: { parent: ["parent_id"] } },
);

const tsk_tasks = new Table(
  {
    folder_id: column.text,
    title: column.text,
    description: column.text,
    priority: column.text, // 'baixa' | 'normal' | 'alta'
    due_at: column.text,
    due_has_time: column.integer, // 0 ou 1
    is_note: column.integer, // 0 = tarefa, 1 = nota
    is_event: column.integer, // 1 = evento (data e hora de início opcional; não se conclui)
    icon: column.text, // ícone escolhido para a nota (chave de FOLDER_ICONS)
    due_tz: column.text,
    completed_at: column.text,
    recurrence: column.text, // null | 'mensal' | 'semestral' | 'anual'
    series_id: column.text,
    recur_day: column.integer, // recorrência: dia do mês escolhido originalmente (31 -> 28/02 -> 31/03)
    link: column.text,
    latitude: column.real,
    longitude: column.real,
    location_label: column.text,
    locations: column.text, // JSON: [{lat, lon, label}]; a 1ª também fica em latitude/longitude/location_label
    created_at: column.text,
    updated_at: column.text,
    deleted_at: column.text,
  },
  {
    indexes: {
      folder: ["folder_id"],
      series: ["series_id"],
      completed: ["completed_at"],
      due: ["due_at"],
    },
  },
);

const tsk_attachments = new Table(
  {
    task_id: column.text,
    kind: column.text, // 'foto' | 'pdf' | 'audio'
    storage_path: column.text,
    file_name: column.text,
    mime_type: column.text,
    size_bytes: column.integer,
    duration_seconds: column.integer,
    created_at: column.text,
    updated_at: column.text,
    deleted_at: column.text,
  },
  { indexes: { task: ["task_id"] } },
);

export const AppSchema = new Schema({
  tsk_folders,
  tsk_tasks,
  tsk_attachments,
});

export type Database = (typeof AppSchema)["types"];
export type TskFolder = Database["tsk_folders"];
export type TskTask = Database["tsk_tasks"];
export type TskAttachment = Database["tsk_attachments"];
