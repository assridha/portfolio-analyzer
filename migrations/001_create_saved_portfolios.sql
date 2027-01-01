create table if not exists saved_portfolios (
  name text primary key,
  payload jsonb not null,
  updated_at timestamptz not null default now()
);
