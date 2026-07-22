-- Sync multi-dispositivo (datos, sin imágenes). Postgres es la fuente de
-- verdad; SQLite local (lib/db.ts, migración v16) sincroniza vía lib/sync.ts.
--
-- Espejo de las 7 tablas locales sincronizables. `id` es el UUID que ya
-- genera el cliente (uuidv4) — sin default. `user_id` + RLS aíslan los datos
-- por cuenta. `updated_at` + `deleted_at` habilitan el cursor de sync y los
-- tombstones de borrado (ver lib/sync.ts).

create table if not exists receipts (
  id                  uuid primary key,
  user_id             uuid not null references auth.users(id) on delete cascade,
  created_at          timestamptz not null,
  updated_at          timestamptz not null,
  receipt_date        text,
  receipt_time        text,
  amount              double precision,
  currency            text,
  amount_usd          double precision,
  exchange_rate       double precision,
  counterparty_name    text,
  counterparty_cuit    text,
  counterparty_type    text,
  counterparty_alias   text,
  counterparty_cbu     text,
  counterparty_bank    text,
  counterparty_account text,
  counterparty_address text,
  counterparty_phone   text,
  counterparty_email   text,
  payment_platform    text,
  receipt_number      text,
  reference_code      text,
  payment_method      text,
  payment_type        text,
  document_type       text,
  category            text,
  subcategory         text,
  tags                text,
  description         text,
  status              text,
  ai_confidence       double precision,
  ai_raw_response     text,
  needs_review        integer,
  image_uri           text,
  image_hash          text,
  extra_data          text,
  event_id            uuid,
  ai_model            text,
  ai_input_tokens     integer,
  ai_output_tokens    integer,
  ai_cost_usd         double precision,
  ai_image_width      integer,
  deleted_at          timestamptz
);
create index if not exists idx_receipts_user_updated on receipts(user_id, updated_at);
alter table receipts enable row level security;
create policy receipts_owner on receipts for all
  using (user_id = auth.uid()) with check (user_id = auth.uid());

create table if not exists tags (
  id          uuid primary key,
  user_id     uuid not null references auth.users(id) on delete cascade,
  name        text not null,
  color       text,
  is_default  integer,
  sort_order  integer,
  updated_at  timestamptz not null,
  deleted_at  timestamptz
);
create index if not exists idx_tags_user_updated on tags(user_id, updated_at);
alter table tags enable row level security;
create policy tags_owner on tags for all
  using (user_id = auth.uid()) with check (user_id = auth.uid());

create table if not exists aliases (
  id          uuid primary key,
  user_id     uuid not null references auth.users(id) on delete cascade,
  alias       text not null,
  created_at  timestamptz not null,
  tags        text,
  updated_at  timestamptz not null,
  deleted_at  timestamptz
);
create index if not exists idx_aliases_user_updated on aliases(user_id, updated_at);
alter table aliases enable row level security;
create policy aliases_owner on aliases for all
  using (user_id = auth.uid()) with check (user_id = auth.uid());

-- Sin id/updated_at propios — se sincroniza como set completo por alias
-- (delete+insert), no fila por fila. Ver lib/sync.ts::syncAliasNames.
create table if not exists alias_names (
  alias_id        uuid not null,
  user_id         uuid not null references auth.users(id) on delete cascade,
  name_normalized text not null,
  original_name   text not null,
  primary key (alias_id, name_normalized)
);
alter table alias_names enable row level security;
create policy alias_names_owner on alias_names for all
  using (user_id = auth.uid()) with check (user_id = auth.uid());

create table if not exists events (
  id          uuid primary key,
  user_id     uuid not null references auth.users(id) on delete cascade,
  name        text not null,
  status      text,
  is_active   integer,
  created_at  timestamptz not null,
  closed_at   timestamptz,
  description text,
  color       text,
  updated_at  timestamptz not null,
  deleted_at  timestamptz
);
create index if not exists idx_events_user_updated on events(user_id, updated_at);
alter table events enable row level security;
create policy events_owner on events for all
  using (user_id = auth.uid()) with check (user_id = auth.uid());

create table if not exists budgets (
  id          uuid primary key,
  user_id     uuid not null references auth.users(id) on delete cascade,
  tag_name    text not null,
  amount      double precision not null,
  currency    text,
  created_at  timestamptz not null,
  updated_at  timestamptz not null,
  deleted_at  timestamptz
);
create index if not exists idx_budgets_user_updated on budgets(user_id, updated_at);
alter table budgets enable row level security;
create policy budgets_owner on budgets for all
  using (user_id = auth.uid()) with check (user_id = auth.uid());

create table if not exists recurring_reminders (
  id                   uuid primary key,
  user_id              uuid not null references auth.users(id) on delete cascade,
  label                text not null,
  amount               double precision,
  day_of_month         integer not null,
  tag_name             text,
  enabled              integer,
  last_reminded_month  text,
  created_at           timestamptz not null,
  updated_at           timestamptz not null,
  deleted_at           timestamptz
);
create index if not exists idx_recurring_user_updated on recurring_reminders(user_id, updated_at);
alter table recurring_reminders enable row level security;
create policy recurring_reminders_owner on recurring_reminders for all
  using (user_id = auth.uid()) with check (user_id = auth.uid());

create table if not exists lookup_values (
  id          uuid primary key,
  user_id     uuid not null references auth.users(id) on delete cascade,
  kind        text not null,
  value       text not null,
  label       text not null,
  is_default  integer,
  sort_order  integer,
  updated_at  timestamptz not null,
  deleted_at  timestamptz
);
create index if not exists idx_lookup_values_user_updated on lookup_values(user_id, updated_at);
alter table lookup_values enable row level security;
create policy lookup_values_owner on lookup_values for all
  using (user_id = auth.uid()) with check (user_id = auth.uid());
