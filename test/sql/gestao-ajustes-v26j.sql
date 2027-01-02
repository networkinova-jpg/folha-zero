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

insert into auth.users (id, email, email_confirmed_at)
values
  ('a1000000-0000-4000-8000-000000000011', 'gestor.um@example.invalid', now()),
  ('a1000000-0000-4000-8000-000000000012', 'gestor.dois@example.invalid', now()),
  ('a1000000-0000-4000-8000-000000000013', 'prest.arquivo@example.invalid', now()),
  ('a1000000-0000-4000-8000-000000000014', 'prest.novo@example.invalid', now())
on conflict (id) do update set email = excluded.email, email_confirmed_at = excluded.email_confirmed_at;

insert into public.painel_empresas (id, nome, gerente_email, gerente_user_id, status)
values
  ('a2000000-0000-4000-8000-000000000011', 'Oficina Arquivo', 'gestor.um@example.invalid', 'a1000000-0000-4000-8000-000000000011', 'ativo'),
  ('a2000000-0000-4000-8000-000000000012', 'Oficina Destino', 'gestor.dois@example.invalid', 'a1000000-0000-4000-8000-000000000012', 'ativo')
on conflict (id) do nothing;

insert into public.painel_licencas (empresa_id, inicio, validade, status)
values
  ('a2000000-0000-4000-8000-000000000011', current_date, current_date + 30, 'ativa'),
  ('a2000000-0000-4000-8000-000000000012', current_date, current_date + 30, 'ativa');

insert into public.gestao_vinculos (empresa_id, user_id, status, consentimento_em, consentimento_texto)
values (
  'a2000000-0000-4000-8000-000000000011',
  'a1000000-0000-4000-8000-000000000013',
  'ativo',
  now(),
  'Concordo em compartilhar com Oficina Arquivo'
);

set role authenticated;
select set_config('request.jwt.claim.sub', 'a1000000-0000-4000-8000-000000000011', false);
do $$
declare
  codigo text;
begin
  codigo := public.gestao_criar_convite('a2000000-0000-4000-8000-000000000011', 'prest.novo@example.invalid', null) ->> 'codigo';
  perform set_config('gestao.codigo.arquivo', codigo, false);
end $$;
reset role;

set role authenticated;
select set_config('request.jwt.claim.sub', '66666666-6666-4666-8666-666666666666', false);
select set_config('request.jwt.claim.email', 'prop.teste@example.invalid', false);
do $$
declare
  antes integer;
  depois integer;
  convite jsonb;
  pedido uuid;
begin
  antes := (public.painel_resumo() ->> 'empresas')::int;
  convite := public.painel_criar_convite('gestor.um@example.invalid', 'gerente', 'a2000000-0000-4000-8000-000000000011');
  perform public.painel_arquivar_empresa('a2000000-0000-4000-8000-000000000011');
  depois := (public.painel_resumo() ->> 'empresas')::int;
  if depois <> antes - 1 then
    raise exception 'resumo ainda conta arquivada % %', antes, depois;
  end if;
  if exists (
    select 1 from jsonb_array_elements(public.painel_listar_empresas()) e
    where e ->> 'id' = 'a2000000-0000-4000-8000-000000000011' and e ->> 'status' is distinct from 'arquivada'
  ) then
    raise exception 'empresa nao arquivou';
  end if;
  begin
    perform public.painel_editar_empresa('a2000000-0000-4000-8000-000000000011', 'Oficina Arquivo', 'outro.gestor@example.invalid');
    raise exception 'ataque passou: editou arquivada';
  exception when others then
    if sqlerrm like 'ataque passou:%' then raise; end if;
    if sqlerrm not like '%empresa_arquivada%' then raise exception 'editar arquivada: %', sqlerrm; end if;
  end;
  begin
    perform public.painel_criar_convite('gestor.dois@example.invalid', 'gerente', 'a2000000-0000-4000-8000-000000000011');
    raise exception 'ataque passou: convite em arquivada';
  exception when others then
    if sqlerrm like 'ataque passou:%' then raise; end if;
    if sqlerrm not like '%empresa_arquivada%' then raise exception 'convite arquivada: %', sqlerrm; end if;
  end;
end $$;
reset role;

update public.painel_empresas
set gerente_user_id = 'a1000000-0000-4000-8000-000000000012',
    gerente_email = 'gestor.dois@example.invalid'
where id = 'a2000000-0000-4000-8000-000000000011';

set role authenticated;
select set_config('request.jwt.claim.sub', '66666666-6666-4666-8666-666666666666', false);
do $$
begin
  begin
    perform public.painel_restaurar_empresa('a2000000-0000-4000-8000-000000000011');
    raise exception 'ataque passou: restaurou com gestor ocupado';
  exception when others then
    if sqlerrm like 'ataque passou:%' then raise; end if;
    if sqlerrm not like '%gerente_varias_empresas%' then raise exception 'restaurar ocupado: %', sqlerrm; end if;
  end;
end $$;
reset role;

do $$
declare n integer;
begin
  select count(*) into n from public.gestao_vinculos
  where user_id = 'a1000000-0000-4000-8000-000000000013' and status = 'ativo';
  if n <> 1 then raise exception 'arquivo mexeu no vinculo %', n; end if;
  select count(*) into n from public.gestao_convites
  where empresa_id = 'a2000000-0000-4000-8000-000000000011' and status = 'rascunho';
  if n <> 0 then raise exception 'convite de prestador continuou %', n; end if;
  select count(*) into n from public.painel_convites
  where empresa_id = 'a2000000-0000-4000-8000-000000000011' and status = 'rascunho';
  if n <> 0 then raise exception 'convite de gestor continuou %', n; end if;
end $$;

set role authenticated;
select set_config('request.jwt.claim.sub', 'a1000000-0000-4000-8000-000000000013', false);
do $$
declare
  posicao jsonb;
begin
  posicao := public.gestao_minha_posicao();
  if posicao ->> 'empresa_status' is distinct from 'arquivada' then
    raise exception 'posicao sem arquivo %', posicao;
  end if;
  if posicao ->> 'status' is distinct from 'ativo' then
    raise exception 'vinculo sumiu no arquivo %', posicao;
  end if;
end $$;
reset role;

set role authenticated;
select set_config('request.jwt.claim.sub', 'a1000000-0000-4000-8000-000000000012', false);
do $$
declare
  codigo text;
  aceito jsonb;
begin
  codigo := public.gestao_criar_convite('a2000000-0000-4000-8000-000000000012', 'prest.arquivo@example.invalid', null) ->> 'codigo';
  perform set_config('gestao.codigo.destino', codigo, false);
end $$;
reset role;

set role authenticated;
select set_config('request.jwt.claim.sub', 'a1000000-0000-4000-8000-000000000013', false);
do $$
declare
  aceito jsonb;
  n integer;
begin
  aceito := public.gestao_aceitar_convite(current_setting('gestao.codigo.destino'));
  if aceito ->> 'status' is distinct from 'pendente_consentimento' then
    raise exception 'nao aceitou depois do arquivo %', aceito;
  end if;
end $$;
reset role;

do $$
declare n integer;
begin
  select count(*) into n from public.gestao_vinculos
  where user_id = 'a1000000-0000-4000-8000-000000000013'
    and empresa_id = 'a2000000-0000-4000-8000-000000000011'
    and status = 'revogado';
  if n <> 1 then raise exception 'vinculo antigo nao encerrou %', n; end if;
  select count(*) into n from public.gestao_vinculos
  where user_id = 'a1000000-0000-4000-8000-000000000013'
    and empresa_id = 'a2000000-0000-4000-8000-000000000012'
    and status = 'pendente_consentimento';
  if n <> 1 then raise exception 'vinculo novo ausente %', n; end if;
end $$;

update public.painel_empresas
set gerente_user_id = 'a1000000-0000-4000-8000-000000000011',
    gerente_email = 'gestor.um@example.invalid'
where id = 'a2000000-0000-4000-8000-000000000011';

set role authenticated;
select set_config('request.jwt.claim.sub', '66666666-6666-4666-8666-666666666666', false);
do $$
declare
  primeiro jsonb;
  segundo jsonb;
begin
  perform public.painel_restaurar_empresa('a2000000-0000-4000-8000-000000000011');
  primeiro := public.painel_criar_convite('gestor.um@example.invalid', 'gerente', 'a2000000-0000-4000-8000-000000000011');
  segundo := public.painel_criar_convite('gestor.dois@example.invalid', 'gerente', 'a2000000-0000-4000-8000-000000000011');
  perform set_config('painel.codigo.primeiro', primeiro ->> 'codigo', false);
  perform set_config('painel.codigo.gestor', segundo ->> 'codigo', false);
end $$;
reset role;

do $$
declare n integer;
begin
  select count(*) into n from public.painel_convites
  where empresa_id = 'a2000000-0000-4000-8000-000000000011' and status = 'rascunho' and tipo = 'gerente';
  if n <> 1 then raise exception 'convite antigo continuou %', n; end if;
  if not exists (
    select 1 from public.painel_convites
    where codigo = current_setting('painel.codigo.primeiro') and status = 'cancelado'
  ) then
    raise exception 'primeiro convite nao cancelou';
  end if;
end $$;

set role authenticated;
select set_config('request.jwt.claim.sub', 'a1000000-0000-4000-8000-000000000012', false);
do $$
declare
  pedido jsonb;
begin
  pedido := public.painel_aceitar_convite(current_setting('painel.codigo.gestor'));
  perform set_config('painel.pedido.gestor', pedido ->> 'pedido', false);
end $$;
reset role;

set role authenticated;
select set_config('request.jwt.claim.sub', '66666666-6666-4666-8666-666666666666', false);
do $$
begin
  begin
    perform public.painel_decidir_pedido(current_setting('painel.pedido.gestor')::uuid, true);
    raise exception 'ataque passou: aprovou gestor ocupado';
  exception when others then
    if sqlerrm like 'ataque passou:%' then raise; end if;
    if sqlerrm not like '%gerente_varias_empresas%' then raise exception 'aprovar ocupado: %', sqlerrm; end if;
  end;
end $$;
reset role;

insert into auth.users (id, email, email_confirmed_at)
values
  ('a1000000-0000-4000-8000-000000000021', 'gestor.troca.a@example.invalid', now()),
  ('a1000000-0000-4000-8000-000000000022', 'gestor.troca.b@example.invalid', now()),
  ('a1000000-0000-4000-8000-000000000023', 'prest.troca@example.invalid', now())
on conflict (id) do update set email = excluded.email, email_confirmed_at = excluded.email_confirmed_at;

insert into public.painel_empresas (id, nome, gerente_email, gerente_user_id, status)
values
  ('a2000000-0000-4000-8000-000000000021', 'Oficina Troca A', 'gestor.troca.a@example.invalid', 'a1000000-0000-4000-8000-000000000021', 'ativo'),
  ('a2000000-0000-4000-8000-000000000022', 'Oficina Troca B', 'gestor.troca.b@example.invalid', 'a1000000-0000-4000-8000-000000000022', 'ativo')
on conflict (id) do nothing;

insert into public.painel_licencas (empresa_id, inicio, validade, status)
values
  ('a2000000-0000-4000-8000-000000000021', current_date, current_date + 30, 'ativa'),
  ('a2000000-0000-4000-8000-000000000022', current_date, current_date + 30, 'ativa');

set role authenticated;
select set_config('request.jwt.claim.sub', 'a1000000-0000-4000-8000-000000000021', false);
do $$
declare codigo text;
begin
  codigo := public.gestao_criar_convite('a2000000-0000-4000-8000-000000000021', 'prest.troca@example.invalid', null) ->> 'codigo';
  perform set_config('gestao.codigo.troca.a', codigo, false);
end $$;
reset role;

set role authenticated;
select set_config('request.jwt.claim.sub', 'a1000000-0000-4000-8000-000000000023', false);
do $$
declare
  vinculo uuid;
begin
  vinculo := (public.gestao_aceitar_convite(current_setting('gestao.codigo.troca.a')) ->> 'vinculo')::uuid;
  perform public.gestao_consentir(vinculo, 'Concordo em compartilhar com Oficina Troca A', true);
  perform public.gestao_dispositivo_abrir('aparelho-troca', 'teste');
  perform public.gestao_enviar_carro(
    'a2000000-0000-4000-8000-000000000021', 'aparelho-troca', 'origem-troca',
    'OS-TROCA', 'Carro troca', 'Tapeçaria', 'Em processo',
    current_date, '08:00', null, null, '[]'::jsonb
  );
end $$;
reset role;

set role authenticated;
select set_config('request.jwt.claim.sub', '66666666-6666-4666-8666-666666666666', false);
do $$
begin
  perform public.painel_arquivar_empresa('a2000000-0000-4000-8000-000000000021');
  begin
    perform public.painel_situacao_empresa('a2000000-0000-4000-8000-000000000021', 'ativo');
    raise exception 'ataque passou: reativou arquivada';
  exception when others then
    if sqlerrm like 'ataque passou:%' then raise; end if;
    if sqlerrm not like '%empresa_arquivada%' then raise exception 'situacao arquivada: %', sqlerrm; end if;
  end;
end $$;
reset role;

set role authenticated;
select set_config('request.jwt.claim.sub', 'a1000000-0000-4000-8000-000000000022', false);
do $$
declare codigo text;
begin
  codigo := public.gestao_criar_convite('a2000000-0000-4000-8000-000000000022', 'prest.troca@example.invalid', null) ->> 'codigo';
  perform set_config('gestao.codigo.troca.b', codigo, false);
end $$;
reset role;

set role authenticated;
select set_config('request.jwt.claim.sub', 'a1000000-0000-4000-8000-000000000023', false);
do $$
declare
  vinculo uuid;
  enviado jsonb;
begin
  vinculo := (public.gestao_aceitar_convite(current_setting('gestao.codigo.troca.b')) ->> 'vinculo')::uuid;
  perform public.gestao_consentir(vinculo, 'Concordo em compartilhar com Oficina Troca B', true);
  enviado := public.gestao_enviar_carro(
    'a2000000-0000-4000-8000-000000000022', 'aparelho-troca', 'origem-troca',
    'OS-TROCA', 'Carro troca', 'Tapeçaria', 'Em processo',
    current_date, '08:00', null, null, '[]'::jsonb
  );
  if enviado ->> 'status' is distinct from 'ativo' then
    raise exception 'nao enviou para a empresa nova %', enviado;
  end if;
end $$;
reset role;

do $$
declare n integer;
begin
  select count(*) into n from public.gestao_carros
  where origem_id = 'origem-troca'
    and empresa_id = 'a2000000-0000-4000-8000-000000000021'
    and status = 'encerrado';
  if n <> 1 then raise exception 'historico da empresa anterior mudou %', n; end if;
  select count(*) into n from public.gestao_carros
  where origem_id = 'origem-troca'
    and empresa_id = 'a2000000-0000-4000-8000-000000000022'
    and status = 'ativo';
  if n <> 1 then raise exception 'carro nao entrou na empresa nova %', n; end if;
  select count(*) into n from public.gestao_carros where origem_id = 'origem-troca';
  if n <> 2 then raise exception 'fichas misturadas %', n; end if;
end $$;

set role authenticated;
select set_config('request.jwt.claim.sub', 'a1000000-0000-4000-8000-000000000022', false);
do $$
declare lista jsonb;
begin
  lista := public.gestao_listar_carros('a2000000-0000-4000-8000-000000000022');
  if jsonb_array_length(lista) <> 1 then raise exception 'lista da empresa nova %', lista; end if;
  if lista -> 0 ->> 'os' is distinct from 'OS-TROCA' then raise exception 'os da empresa nova %', lista; end if;
end $$;
reset role;

set role authenticated;
select set_config('request.jwt.claim.sub', 'a1000000-0000-4000-8000-000000000021', false);
do $$
begin
  perform public.gestao_listar_carros('a2000000-0000-4000-8000-000000000022');
  raise exception 'ataque passou: gestor antigo leu a empresa nova';
exception when insufficient_privilege then null;
when others then
  if sqlerrm like 'ataque passou:%' then raise; end if;
end $$;
reset role;
