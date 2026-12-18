-- =====================================================================
-- Meu Bolso · ATUALIZAÇÃO: receitas que contam pelo mês em que foram recebidas
-- Rode uma vez no Supabase > SQL Editor > New query > Run.
--
-- Para quem organiza o app pela fatura: as origens escolhidas (ex.: Vale) entram
-- na fatura que FECHA no mesmo mês do recebimento. Ex.: fatura fecha dia 16 e o
-- vale cai dia 20/dez -> conta na Fatura dez (16/nov a 15/dez), não na de janeiro.
-- Cada pessoa escolhe as suas; vazio = comportamento normal.
-- =====================================================================

alter table public.profiles
  add column if not exists income_month_sources text[] not null default '{}';

do $$ begin
  alter table public.profiles add constraint profiles_income_month_sources_check
    check (income_month_sources <@ array['salario', 'vale', 'freelancer', 'presente', 'outro']::text[]);
exception when duplicate_object then null; end $$;

-- A pessoa só altera a PRÓPRIA escolha (e nada mais do perfil).
create or replace function public.set_income_month_sources(fontes text[])
returns void language plpgsql volatile security definer set search_path = '' as $$
begin
  if auth.uid() is null then
    raise exception 'Faça login primeiro';
  end if;
  update public.profiles
  set income_month_sources = coalesce((select array_agg(distinct f) from unnest(fontes) f), '{}')
  where id = auth.uid();
end;
$$;
revoke execute on function public.set_income_month_sources(text[]) from public, anon;
grant execute on function public.set_income_month_sources(text[]) to authenticated;
