-- =====================================================================
-- Meu Bolso · ATUALIZAÇÃO: "despertador" para o Supabase grátis não pausar o projeto
-- Rode uma vez no Supabase > SQL Editor > New query > Run.
-- Um robô do GitHub chama keepalive() uma vez por dia (veja .github/workflows/keepalive.yml).
-- =====================================================================

-- Uma única linha com a hora da última visita do robô.
create table if not exists public.keepalive (
  id int primary key default 1 check (id = 1),
  pinged_at timestamptz not null default now()
);
alter table public.keepalive enable row level security; -- sem políticas: ninguém lê ou altera direto

-- Grava a hora atual (uma escrita de verdade no banco conta como atividade).
create or replace function public.keepalive()
returns timestamptz language sql volatile security definer set search_path = '' as $$
  insert into public.keepalive (id, pinged_at) values (1, now())
  on conflict (id) do update set pinged_at = excluded.pinged_at
  returning pinged_at;
$$;

revoke execute on function public.keepalive() from public;
grant execute on function public.keepalive() to anon, authenticated;
