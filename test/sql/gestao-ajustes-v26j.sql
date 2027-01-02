-- Prova local dos ajustes v26j. Não lê copias_conta e não apaga histórico de revogação.

do $$
declare
  definer boolean;
begin
  select p.prosecdef into definer
  from pg_catalog.pg_proc p
  join pg_catalog.pg_namespace n on n.oid = p.pronamespace
  where n.nspname = 'public' and p.proname = 'gestao_retirar_carro';
  if definer then raise exception 'retirar exposto e security definer'; end if;
  select p.prosecdef into definer
  from pg_catalog.pg_proc p
  join pg_catalog.pg_namespace n on n.oid = p.pronamespace
  where n.nspname = 'private' and p.proname = 'gestao_retirar_carro';
  if definer is distinct from true then raise exception 'retirar privado sem definer'; end if;
  if has_function_privilege('anon', 'public.gestao_retirar_carro(uuid,text,text)', 'execute')
     or has_function_privilege('anon', 'public.gestao_mover_prestador(uuid,uuid)', 'execute')
     or has_function_privilege('anon', 'public.painel_cancelar_convite(uuid)', 'execute')
     or has_function_privilege('anon', 'public.painel_arquivar_empresa(uuid)', 'execute')
     or has_table_privilege('authenticated', 'public.gestao_carros', 'select') then
    raise exception 'grant folgado nos ajustes';
  end if;
end $$;

update auth.users
set raw_user_meta_data = '{"full_name":"Prestador da Silva"}'::jsonb
where id = 'a1000000-0000-4000-8000-000000000002';

set role authenticated;
select set_config('request.jwt.claim.sub', 'a1000000-0000-4000-8000-000000000001', false);
do $$
declare
  lista jsonb;
  vinculos jsonb;
  equipe uuid;
  repetida jsonb;
begin
  lista := public.gestao_listar_carros('a2000000-0000-4000-8000-000000000001');
  vinculos := public.gestao_listar_vinculos('a2000000-0000-4000-8000-000000000001');
  if lista::text ilike '%valor%' or lista::text ilike '%observacao%' then
    raise exception 'lista vazou dado particular';
  end if;
  if not exists (
    select 1 from jsonb_array_elements(lista) e
    where e ->> 'prestador_nome' = 'Prestador da Silva'
  ) and jsonb_array_length(lista) > 0 then
    raise exception 'nome do prestador ausente %', lista;
  end if;
  begin
    equipe := (public.gestao_criar_equipe('a2000000-0000-4000-8000-000000000001', 'Time A') ->> 'equipe')::uuid;
    raise exception 'ataque passou: equipe repetida';
  exception when unique_violation then null;
  when others then
    if sqlerrm like 'ataque passou:%' then raise; end if;
    if sqlerrm not like '%equipe_repetida%' then raise exception 'duplicata: %', sqlerrm; end if;
  end;
  equipe := (public.gestao_criar_equipe('a2000000-0000-4000-8000-000000000001', 'Time B') ->> 'equipe')::uuid;
  perform public.gestao_renomear_equipe(equipe, 'Time B2');
  if not exists (
    select 1
    from jsonb_array_elements(public.gestao_listar_equipes_convites('a2000000-0000-4000-8000-000000000001') -> 'equipes') e
    where e ->> 'id' = equipe::text and e ->> 'nome' = 'Time B2'
  ) then
    raise exception 'nao renomeou';
  end if;
end $$;
reset role;

set role authenticated;
select set_config('request.jwt.claim.sub', 'a1000000-0000-4000-8000-000000000002', false);
do $$
declare
  resposta jsonb;
  n integer;
begin
  -- depois da revogação o prestador não retira ficha; o histórico encerrado permanece
  begin
    resposta := public.gestao_retirar_carro('a2000000-0000-4000-8000-000000000001', 'aparelho-prestador-2', 'origem-1');
    raise exception 'ataque passou: retirou depois da revogacao';
  exception when insufficient_privilege then null;
  when others then
    if sqlerrm like 'ataque passou:%' then raise; end if;
    if sqlerrm not like '%sem_consentimento%' then raise exception 'retirar revogado: %', sqlerrm; end if;
  end;
end $$;
reset role;

do $$
declare n integer;
begin
  select count(*) into n from public.gestao_carros where origem_id = 'origem-1' and status = 'encerrado';
  if n <> 1 then raise exception 'historico sumiu %', n; end if;
end $$;

insert into private.painel_donos (user_id)
values ('66666666-6666-4666-8666-666666666666')
on conflict (user_id) do update set ativo = true;

update public.painel_empresas
set gerente_user_id = 'a1000000-0000-4000-8000-000000000001',
    gerente_email = 'gestao.gerente@example.invalid'
where id = 'a2000000-0000-4000-8000-000000000001';

set role authenticated;
select set_config('request.jwt.claim.sub', '66666666-6666-4666-8666-666666666666', false);
select set_config('request.jwt.claim.email', 'prop.teste@example.invalid', false);
do $$
declare
  resposta jsonb;
begin
  resposta := public.painel_editar_empresa('a2000000-0000-4000-8000-000000000001', 'Oficina Norte Gestao', 'novo.gestor@example.invalid');
  if resposta ->> 'acesso_alterado' is distinct from 'false' then raise exception 'acesso mudou cedo %', resposta; end if;
  if resposta ->> 'convite_gestor' is distinct from 'true' then raise exception 'sem convite %', resposta; end if;
  if not exists (
    select 1 from jsonb_array_elements(public.painel_listar_empresas()) e
    where e ->> 'id' = 'a2000000-0000-4000-8000-000000000001'
      and e ->> 'gerente_email' = 'gestao.gerente@example.invalid'
  ) then
    raise exception 'gestor trocado sem aprovacao';
  end if;
  perform public.painel_situacao_empresa('a2000000-0000-4000-8000-000000000001', 'suspenso');
  perform public.painel_arquivar_empresa('a2000000-0000-4000-8000-000000000001');
  if not exists (
    select 1 from jsonb_array_elements(public.painel_listar_empresas()) e
    where e ->> 'id' = 'a2000000-0000-4000-8000-000000000001'
      and e ->> 'status' = 'arquivada'
      and e ->> 'status_antes_arquivo' = 'suspenso'
  ) then
    raise exception 'nao arquivou';
  end if;
  perform public.painel_restaurar_empresa('a2000000-0000-4000-8000-000000000001');
  if not exists (
    select 1 from jsonb_array_elements(public.painel_listar_empresas()) e
    where e ->> 'id' = 'a2000000-0000-4000-8000-000000000001' and e ->> 'status' = 'suspenso'
  ) then
    raise exception 'nao restaurou o estado anterior';
  end if;
  perform public.painel_situacao_empresa('a2000000-0000-4000-8000-000000000001', 'ativo');
end $$;
reset role;

set role authenticated;
select set_config('request.jwt.claim.sub', 'a1000000-0000-4000-8000-000000000001', false);
do $$
begin
  perform public.painel_arquivar_empresa('a2000000-0000-4000-8000-000000000001');
  raise exception 'ataque passou: gestor arquivou';
exception when insufficient_privilege then null;
when others then
  if sqlerrm like 'ataque passou:%' then raise; end if;
end $$;
reset role;

set role anon;
do $$
begin
  perform public.gestao_retirar_carro('a2000000-0000-4000-8000-000000000001', 'aparelho-prestador-2', 'origem-1');
  raise exception 'ataque passou: anon retirou';
exception when insufficient_privilege then null;
when others then
  if sqlerrm like 'ataque passou:%' then raise; end if;
  raise exception 'anon: %', sqlerrm;
end $$;
reset role;
