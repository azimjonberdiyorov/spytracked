-- Supabase SQL Editor'da bir marta ishga tushiring

create table if not exists business_connections (
  id text primary key,
  user_id bigint not null,
  user_chat_id bigint,
  is_enabled boolean not null default false,
  updated_at timestamptz not null default now()
);

create table if not exists messages (
  id bigserial primary key,
  business_connection_id text,
  chat_id bigint not null,
  message_id bigint not null,
  chat_title text,
  sender_id bigint,
  sender_name text,
  sender_username text,
  is_outgoing boolean not null default false,
  text text,
  media_type text,
  file_id text,
  is_view_once boolean not null default false,
  sent_at timestamptz not null default now(),
  is_edited boolean not null default false,
  old_text text,
  edit_history jsonb not null default '[]'::jsonb,
  edited_at timestamptz,
  is_deleted boolean not null default false,
  deleted_at timestamptz,
  unique (chat_id, message_id)
);

create index if not exists messages_chat_sent_idx on messages (chat_id, sent_at desc);

-- service_role RLS'ni chetlab o'tadi, boshqalar esa kira olmaydi
alter table messages enable row level security;
alter table business_connections enable row level security;

create or replace function get_chats()
returns table (
  chat_id bigint, chat_title text, username text, total bigint,
  edited_count bigint, deleted_count bigint, last_at timestamptz, last_text text
)
language sql stable as $$
  with last as (
    select distinct on (m.chat_id) m.chat_id,
      coalesce(m.text, case when m.media_type is not null then '[' || m.media_type || ']' end) as last_text
    from messages m order by m.chat_id, m.sent_at desc
  )
  select m.chat_id,
         max(m.chat_title),
         max(m.sender_username) filter (where not m.is_outgoing),
         count(*),
         count(*) filter (where m.is_edited),
         count(*) filter (where m.is_deleted),
         max(m.sent_at),
         l.last_text
  from messages m join last l on l.chat_id = m.chat_id
  group by m.chat_id, l.last_text
  order by max(m.sent_at) desc;
$$;
