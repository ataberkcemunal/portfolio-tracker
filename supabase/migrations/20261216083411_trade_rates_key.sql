alter table public.trade_rates add column id uuid primary key default gen_random_uuid();
