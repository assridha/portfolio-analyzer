create table if not exists owned_portfolios (
  owner text not null,
  name text not null,
  payload jsonb not null,
  updated_at timestamptz not null default now(),
  primary key (owner, name)
);
