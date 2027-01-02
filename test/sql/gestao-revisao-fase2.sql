-- Depois de todas as migrações: lista completa, recuperação segura e isolamento.

do $$
declare
  empresa jsonb;
  gerado jsonb;
  reserva jsonb;
  marcado jsonb;
  dono uuid := '66666666-6666-4666-8666-666666666666';
  empresa_id uuid := 'a2000000-0000-4000-8000-000000000001';
begin
  perform set_config('request.jwt.claim.sub', dono::text, true);
  set role authenticated;
  if not exists (
    select 1 from jsonb_array_elements(public.painel_listar_empresas()) e
    where e ->> 'id' = empresa_id::text
      and e ? 'status_antes_arquivo'
      and e ? 'slug'
      and e ? 'logo_path'
      and e ? 'cor'
  ) then
    raise exception 'lista final sem status_antes_arquivo, slug, logo ou cor';
  end if;
  perform public.painel_situacao_empresa(empresa_id, 'suspenso');
  perform public.painel_arquivar_empresa(empresa_id);
  select e into empresa
  from jsonb_array_elements(public.painel_listar_empresas()) e
  where e ->> 'id' = empresa_id::text;
  if empresa ->> 'status' is distinct from 'arquivada'
     or empresa ->> 'status_antes_arquivo' is distinct from 'suspenso' then
    raise exception 'arquivo perdeu o status anterior %', empresa;
  end if;
  perform public.painel_restaurar_empresa(empresa_id);
  select e into empresa
  from jsonb_array_elements(public.painel_listar_empresas()) e
  where e ->> 'id' = empresa_id::text;
  if empresa ->> 'status' is distinct from 'suspenso' then
    raise exception 'restauracao nao voltou o status anterior %', empresa;
  end if;
  perform public.painel_situacao_empresa(empresa_id, 'ativo');
  reset role;

  -- conta existente que já entrou continua pedindo Google
  if private.gestao_conta_codigo_permitida('conta.existente@example.invalid', empresa_id, 'equipe') is distinct from 'use_google' then
    raise exception 'conta existente deixou de pedir Google';
  end if;
  marcado := private.gestao_marcar_conta_codigo('c1000000-0000-4000-8000-000000000001', 'conta.existente@example.invalid');
  if marcado ->> 'ok' is distinct from 'false' then
    raise exception 'conta que ja entrou foi marcada';
  end if;

  -- conta criada de outro jeito, mesmo sem entrar, nao pode ser recuperada
  insert into auth.users (id, email, email_confirmed_at, last_sign_in_at, raw_app_meta_data)
  values ('c1000000-0000-4000-8000-000000000077', 'outra.origem@example.invalid', now(), null, '{"provider":"email"}'::jsonb)
  on conflict (id) do update set email = excluded.email, last_sign_in_at = null, raw_app_meta_data = excluded.raw_app_meta_data;
  insert into public.gestao_convites (codigo, email, empresa_id, status, criado_por)
  values ('convoutra1', 'outra.origem@example.invalid', empresa_id, 'rascunho', 'a1000000-0000-4000-8000-000000000001')
  on conflict (codigo) do nothing;
  if private.gestao_conta_codigo_permitida('outra.origem@example.invalid', empresa_id, 'equipe') is distinct from 'use_google' then
    raise exception 'conta de outra origem ficou recuperavel';
  end if;
  marcado := private.gestao_marcar_conta_por_email('outra.origem@example.invalid');
  if marcado ->> 'ok' is distinct from 'false' then
    raise exception 'conta de outra origem foi marcada';
  end if;

  -- conta criada por este fluxo, ainda sem marca, pode ser recuperada
  insert into auth.users (id, email, email_confirmed_at, last_sign_in_at, raw_app_meta_data)
  values ('c1000000-0000-4000-8000-000000000099', 'codigo.orfa@example.invalid', now(), null, '{"folha_codigo_acesso":true}'::jsonb)
  on conflict (id) do update set email = excluded.email, last_sign_in_at = null, raw_app_meta_data = excluded.raw_app_meta_data;
  insert into public.gestao_convites (codigo, email, empresa_id, status, criado_por)
  values ('convorfa01', 'codigo.orfa@example.invalid', empresa_id, 'rascunho', 'a1000000-0000-4000-8000-000000000001')
  on conflict (codigo) do nothing;
  if private.gestao_conta_codigo_permitida('codigo.orfa@example.invalid', empresa_id, 'equipe') is distinct from 'marcar' then
    raise exception 'conta orfa nao ficou recuperavel';
  end if;
  perform set_config('request.jwt.claim.sub', 'a1000000-0000-4000-8000-000000000001', true);
  set role authenticated;
  gerado := public.gestao_gerar_codigo_acesso(empresa_id, 'codigo.orfa@example.invalid');
  reset role;
  reserva := private.gestao_reservar_codigo('codigo.orfa@example.invalid', gerado ->> 'codigo', 'oficina-norte-gestao');
  if reserva ->> 'ok' is distinct from 'true' or reserva ->> 'marcar_conta' is distinct from 'true' then
    raise exception 'reserva da conta orfa falhou %', reserva;
  end if;
  marcado := private.gestao_marcar_conta_por_email('codigo.orfa@example.invalid');
  if marcado ->> 'ok' is distinct from 'true' then
    raise exception 'recuperacao da conta orfa falhou';
  end if;
  if private.gestao_conta_codigo_permitida('codigo.orfa@example.invalid', empresa_id, 'equipe') is distinct from 'ok' then
    raise exception 'conta recuperada nao entrou no fluxo';
  end if;
  perform private.gestao_liberar_codigo((reserva ->> 'reserva')::uuid);

  -- Dono nunca entra pela recuperação
  update auth.users set last_sign_in_at = null where id = dono;
  marcado := private.gestao_marcar_conta_por_email('prop.teste@example.invalid');
  if marcado ->> 'ok' is distinct from 'false' then
    raise exception 'dono foi marcado pelo codigo';
  end if;
end $$;

do $$
begin
  if has_function_privilege('anon', 'public.gestao_marcar_conta_por_email(text)', 'execute')
     or has_function_privilege('authenticated', 'public.gestao_marcar_conta_por_email(text)', 'execute') then
    raise exception 'marca por email ficou aberta';
  end if;
  if has_function_privilege('anon', 'public.painel_listar_empresas()', 'execute') then
    raise exception 'anon listou empresas depois da revisao';
  end if;
end $$;

-- o convite da equipe continua aceito pelo código do convite
do $$
declare
  aceite jsonb;
begin
  insert into auth.users (id, email, email_confirmed_at, last_sign_in_at)
  values ('c1000000-0000-4000-8000-000000000088', 'convite.manual@example.invalid', now(), now())
  on conflict (id) do nothing;
  insert into public.gestao_convites (codigo, email, empresa_id, status, criado_por)
  values ('convmanual1', 'convite.manual@example.invalid', 'a2000000-0000-4000-8000-000000000001', 'rascunho', 'a1000000-0000-4000-8000-000000000001')
  on conflict (codigo) do nothing;
  perform set_config('request.jwt.claim.sub', 'c1000000-0000-4000-8000-000000000088', true);
  set role authenticated;
  aceite := public.gestao_aceitar_convite('convmanual1');
  reset role;
  if aceite ->> 'ok' is distinct from 'true' then
    raise exception 'codigo do convite nao foi aceito %', aceite;
  end if;
  if not exists (
    select 1 from public.gestao_vinculos
    where user_id = 'c1000000-0000-4000-8000-000000000088'
      and empresa_id = 'a2000000-0000-4000-8000-000000000001'
  ) then
    raise exception 'aceite do convite nao criou vinculo';
  end if;
end $$;

-- depois de todas as migrações, as funções do PR 7 continuam no lugar
do $$
declare
  enviar text;
  retirar text;
  situacao text;
  lista text;
begin
  select pg_catalog.pg_get_functiondef('private.gestao_enviar_carro(uuid,text,text,text,text,text,text,date,text,date,text,jsonb)'::regprocedure)
    into enviar;
  select pg_catalog.pg_get_functiondef('private.gestao_retirar_carro(uuid,text,text)'::regprocedure)
    into retirar;
  select pg_catalog.pg_get_functiondef('private.painel_situacao_empresa(uuid,text)'::regprocedure)
    into situacao;
  select pg_catalog.pg_get_functiondef('private.painel_listar_empresas()'::regprocedure)
    into lista;
  if enviar is null or position('and empresa_id = p_empresa' in enviar) = 0 or position('status = ''ativo''' in enviar) = 0 then
    raise exception 'envio final perdeu o recorte por empresa';
  end if;
  if retirar is null or position('and empresa_id = p_empresa' in retirar) = 0 then
    raise exception 'retirada final perdeu o recorte por empresa';
  end if;
  if situacao is null or position('empresa_arquivada' in situacao) = 0 then
    raise exception 'situacao final nao protege empresa arquivada';
  end if;
  if lista is null
     or position('status_antes_arquivo' in lista) = 0
     or position('slug' in lista) = 0
     or position('logo_path' in lista) = 0
     or position('cor' in lista) = 0 then
    raise exception 'lista final perdeu campos do arquivo ou da marca';
  end if;
  if not exists (
    select 1 from pg_catalog.pg_constraint
    where conname = 'gestao_carros_empresa_prestador_origem'
  ) then
    raise exception 'carro continua unico sem a empresa';
  end if;
end $$;
