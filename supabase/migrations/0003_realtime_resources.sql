-- Live updates: the inventory and agreements change on every open page (row rules still apply).
alter publication supabase_realtime add table public.resources, public.agreements;
