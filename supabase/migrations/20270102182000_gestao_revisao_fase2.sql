-- Arquivo para revisão. Aditivo. Não aplicar por este agente.
-- Depois de todas as migrações anteriores, a lista de empresas devolve
-- status_antes_arquivo, slug, logo_path e cor.
-- O Dono lê o próprio bucket para enviar, trocar e apagar o logo.
-- anon continua sem listar arquivos. O arquivo público abre pelo endereço conhecido.
-- Conta criada pelo código e ainda sem marca pode ser recuperada se nunca entrou.
-- Conta que já entrou, Dono, gestor ou prestador de outra empresa continua em Google.

create or replace function private.painel_listar_empresas()
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  perform private.painel_exigir_dono();
  return coalesce((
    select jsonb_agg(jsonb_build_object(
      'id', e.id,
      'nome', e.nome,
      'slug', e.slug,
      'logo_path', e.logo_path,
      'cor', e.cor,
      'gerente_email', e.gerente_email,
      'status', e.status,
      'status_antes_arquivo', e.status_antes_arquivo,
      'licenca_validade', l.validade,
      'licenca_status', l.status
    ) order by e.nome)
    from public.painel_empresas e
    left join lateral (
      select validade, status from public.painel_licencas
      where empresa_id = e.id
      order by validade desc
      limit 1
    ) l on true
    where private.painel_nome_empresa(e.nome) <> 'inova blindagem'
  ), '[]'::jsonb);
end;
$$;

create or replace function private.gestao_conta_codigo_recuperavel(p_user uuid, p_email text)
returns boolean
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  email_limpo text;
  tem_identidade boolean := false;
begin
  email_limpo := private.gestao_email_limpo(p_email);
  if p_user is null or email_limpo = '' then
    return false;
  end if;
  if exists (select 1 from private.painel_donos d where d.user_id = p_user and d.ativo) then
    return false;
  end if;
  if exists (select 1 from private.gestao_contas_codigo c where c.user_id = p_user) then
    return false;
  end if;
  if not exists (
    select 1 from auth.users u
    where u.id = p_user
      and lower(pg_catalog.btrim(u.email)) = email_limpo
      and u.deleted_at is null
      and u.last_sign_in_at is null
  ) then
    return false;
  end if;
  if exists (
    select 1 from public.painel_empresas e
    where e.gerente_user_id = p_user
  ) then
    return false;
  end if;
  if exists (
    select 1 from public.gestao_vinculos v
    where v.user_id = p_user
  ) then
    return false;
  end if;
  if exists (
    select 1 from information_schema.tables
    where table_schema = 'auth' and table_name = 'identities'
  ) then
    execute
      'select exists (
         select 1 from auth.identities i
         where i.user_id = $1
           and i.provider is distinct from ''email''
       )'
      into tem_identidade
      using p_user;
    if tem_identidade then
      return false;
    end if;
  end if;
  return true;
end;
$$;

revoke all on function private.gestao_conta_codigo_recuperavel(uuid, text) from public, anon, authenticated;

create or replace function private.gestao_conta_codigo_permitida(p_email text, p_empresa uuid, p_papel text)
returns text
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  email_limpo text;
  uid uuid;
begin
  email_limpo := private.gestao_email_limpo(p_email);
  select u.id into uid
  from auth.users u
  where lower(pg_catalog.btrim(u.email)) = email_limpo
    and u.deleted_at is null
  order by u.id
  limit 1;
  if uid is null then
    return 'criar';
  end if;
  if exists (select 1 from private.painel_donos d where d.user_id = uid and d.ativo) then
    return 'use_google';
  end if;
  if not exists (select 1 from private.gestao_contas_codigo c where c.user_id = uid) then
    if private.gestao_conta_codigo_recuperavel(uid, email_limpo) then
      return 'marcar';
    end if;
    return 'use_google';
  end if;
  if exists (
    select 1 from public.painel_empresas e
    where e.gerente_user_id = uid
      and e.id is distinct from p_empresa
      and e.status is distinct from 'arquivada'
  ) then
    return 'invalido';
  end if;
  if p_papel = 'equipe' and exists (
    select 1 from public.painel_empresas e
    where e.gerente_user_id = uid
      and e.status is distinct from 'arquivada'
  ) then
    return 'invalido';
  end if;
  if exists (
    select 1 from public.gestao_vinculos v
    where v.user_id = uid
      and v.empresa_id is distinct from p_empresa
      and v.status in ('ativo', 'pendente_consentimento')
  ) then
    return 'invalido';
  end if;
  if p_papel = 'gerente' and exists (
    select 1 from public.gestao_vinculos v
    where v.user_id = uid
      and v.status in ('ativo', 'pendente_consentimento')
  ) then
    return 'invalido';
  end if;
  return 'ok';
end;
$$;

revoke all on function private.gestao_conta_codigo_permitida(text, uuid, text) from public, anon, authenticated;

create or replace function private.gestao_emitir_codigo(p_empresa uuid, p_email text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  email_limpo text;
  papel text;
  codigo text;
  sal text;
  validade timestamptz;
  elegivel text;
begin
  email_limpo := private.gestao_email_limpo(p_email);
  if p_empresa is null or email_limpo = '' or email_limpo !~ '^[^[:space:]@]+@[^[:space:]@]+\.[^[:space:]@]+$' then
    raise exception 'email_invalido' using errcode = '22023';
  end if;
  if not exists (select 1 from public.painel_empresas where id = p_empresa and status = 'ativo') then
    raise exception 'empresa_ausente' using errcode = '22023';
  end if;
  papel := private.gestao_papel_codigo(p_empresa, email_limpo);
  if papel is null then
    raise exception 'convite_ausente' using errcode = '22023';
  end if;
  elegivel := private.gestao_conta_codigo_permitida(email_limpo, p_empresa, papel);
  if elegivel = 'use_google' then
    raise exception 'use_google' using errcode = '42501';
  end if;
  if elegivel is distinct from 'criar' and elegivel is distinct from 'ok' and elegivel is distinct from 'marcar' then
    raise exception 'conta_nao_permitida' using errcode = '42501';
  end if;
  update private.gestao_codigos_acesso
  set revogado_em = coalesce(revogado_em, now()),
      reservado_em = null,
      reserva_id = null
  where empresa_id = p_empresa
    and email = email_limpo
    and usado_em is null
    and revogado_em is null;
  codigo := private.gestao_codigo_seis();
  sal := encode(sha256(convert_to(pg_catalog.gen_random_uuid()::text || pg_catalog.clock_timestamp()::text, 'UTF8')), 'hex');
  validade := now() + interval '2 hours';
  insert into private.gestao_codigos_acesso (
    empresa_id, email, papel, codigo_hash, codigo_sal, expira_em, criado_por
  ) values (
    p_empresa, email_limpo, papel, private.gestao_hash_codigo(sal, email_limpo, codigo), sal, validade, auth.uid()
  );
  return jsonb_build_object(
    'ok', true,
    'codigo', codigo,
    'email', email_limpo,
    'papel', papel,
    'expira_em', validade
  );
end;
$$;

revoke all on function private.gestao_emitir_codigo(uuid, text) from public, anon, authenticated;

create or replace function private.gestao_reservar_codigo(p_email text, p_codigo text, p_slug text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  linha private.gestao_codigos_acesso%rowtype;
  email_limpo text;
  codigo_limpo text;
  slug_limpo text;
  empresa uuid;
  papel_atual text;
  elegivel text;
  reserva uuid;
begin
  email_limpo := private.gestao_email_limpo(p_email);
  codigo_limpo := pg_catalog.btrim(coalesce(p_codigo, ''));
  slug_limpo := private.painel_slug_empresa(p_slug);
  if email_limpo <> '' and private.gestao_limite_estourado('email:' || email_limpo, 5) then
    return jsonb_build_object('ok', false, 'motivo', 'bloqueado');
  end if;
  if email_limpo = '' or codigo_limpo !~ '^[0-9]{6}$' then
    if email_limpo <> '' then perform private.gestao_limite_falha('email:' || email_limpo, 5); end if;
    return jsonb_build_object('ok', false, 'motivo', 'invalido');
  end if;
  if slug_limpo is not null and slug_limpo <> '' then
    select id into empresa
    from public.painel_empresas
    where slug = slug_limpo and status = 'ativo';
    if empresa is null then
      perform private.gestao_limite_falha('email:' || email_limpo, 5);
      return jsonb_build_object('ok', false, 'motivo', 'invalido');
    end if;
  end if;
  select * into linha
  from private.gestao_codigos_acesso
  where email = email_limpo
    and (empresa is null or empresa_id = empresa)
    and usado_em is null
    and revogado_em is null
  order by criado_em desc
  limit 1
  for update;
  if not found then
    perform private.gestao_limite_falha('email:' || email_limpo, 5);
    return jsonb_build_object('ok', false, 'motivo', 'invalido');
  end if;
  if linha.reservado_em is not null and linha.reservado_em > now() - interval '2 minutes' then
    return jsonb_build_object('ok', false, 'motivo', 'invalido');
  end if;
  if linha.bloqueado_ate is not null and linha.bloqueado_ate > now() then
    return jsonb_build_object('ok', false, 'motivo', 'bloqueado');
  end if;
  if linha.expira_em <= now() then
    perform private.gestao_limite_falha('email:' || email_limpo, 5);
    return jsonb_build_object('ok', false, 'motivo', 'invalido');
  end if;
  if not exists (select 1 from public.painel_empresas e where e.id = linha.empresa_id and e.status = 'ativo') then
    return jsonb_build_object('ok', false, 'motivo', 'invalido');
  end if;
  if linha.codigo_hash is distinct from private.gestao_hash_codigo(linha.codigo_sal, email_limpo, codigo_limpo) then
    update private.gestao_codigos_acesso
    set tentativas = tentativas + 1,
        bloqueado_ate = case when tentativas + 1 >= 5 then now() + interval '15 minutes' else bloqueado_ate end
    where id = linha.id;
    perform private.gestao_limite_falha('email:' || email_limpo, 5);
    return jsonb_build_object('ok', false, 'motivo', case when linha.tentativas + 1 >= 5 then 'bloqueado' else 'invalido' end);
  end if;
  papel_atual := private.gestao_papel_codigo(linha.empresa_id, email_limpo);
  if papel_atual is null or papel_atual is distinct from linha.papel then
    update private.gestao_codigos_acesso set revogado_em = now() where id = linha.id;
    return jsonb_build_object('ok', false, 'motivo', 'invalido');
  end if;
  if empresa is not null and linha.empresa_id is distinct from empresa then
    return jsonb_build_object('ok', false, 'motivo', 'invalido');
  end if;
  elegivel := private.gestao_conta_codigo_permitida(email_limpo, linha.empresa_id, linha.papel);
  if elegivel = 'use_google' then
    return jsonb_build_object('ok', false, 'motivo', 'use_google');
  end if;
  if elegivel is distinct from 'criar' and elegivel is distinct from 'ok' and elegivel is distinct from 'marcar' then
    return jsonb_build_object('ok', false, 'motivo', 'invalido');
  end if;
  reserva := gen_random_uuid();
  update private.gestao_codigos_acesso
  set reservado_em = now(),
      reserva_id = reserva,
      tentativas = 0,
      bloqueado_ate = null
  where id = linha.id;
  return jsonb_build_object(
    'ok', true,
    'email', email_limpo,
    'reserva', reserva,
    'criar_conta', elegivel = 'criar',
    'marcar_conta', elegivel = 'marcar'
  );
end;
$$;

revoke all on function private.gestao_reservar_codigo(text, text, text) from public, anon, authenticated;
grant execute on function private.gestao_reservar_codigo(text, text, text) to service_role;

create or replace function private.gestao_marcar_conta_codigo(p_user uuid, p_email text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  email_limpo text;
begin
  email_limpo := private.gestao_email_limpo(p_email);
  if p_user is null or email_limpo = '' then
    return jsonb_build_object('ok', false);
  end if;
  if exists (select 1 from private.painel_donos d where d.user_id = p_user and d.ativo) then
    return jsonb_build_object('ok', false);
  end if;
  if exists (
    select 1 from auth.users u
    where u.id = p_user
      and lower(pg_catalog.btrim(u.email)) is distinct from email_limpo
  ) then
    return jsonb_build_object('ok', false);
  end if;
  if exists (select 1 from private.gestao_contas_codigo c where c.user_id = p_user) then
    return jsonb_build_object('ok', true);
  end if;
  if not private.gestao_conta_codigo_recuperavel(p_user, email_limpo) then
    return jsonb_build_object('ok', false);
  end if;
  insert into private.gestao_contas_codigo (user_id, email)
  values (p_user, email_limpo)
  on conflict (user_id) do nothing;
  return jsonb_build_object('ok', true);
end;
$$;

revoke all on function private.gestao_marcar_conta_codigo(uuid, text) from public, anon, authenticated;
grant execute on function private.gestao_marcar_conta_codigo(uuid, text) to service_role;

create or replace function private.gestao_marcar_conta_por_email(p_email text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  email_limpo text;
  uid uuid;
begin
  email_limpo := private.gestao_email_limpo(p_email);
  select u.id into uid
  from auth.users u
  where lower(pg_catalog.btrim(u.email)) = email_limpo
    and u.deleted_at is null
  order by u.id
  limit 1;
  if uid is null then
    return jsonb_build_object('ok', false);
  end if;
  return private.gestao_marcar_conta_codigo(uid, email_limpo);
end;
$$;

revoke all on function private.gestao_marcar_conta_por_email(text) from public, anon, authenticated;
grant execute on function private.gestao_marcar_conta_por_email(text) to service_role;

create or replace function public.gestao_marcar_conta_por_email(p_email text)
returns jsonb
language plpgsql
security invoker
set search_path = ''
as $$
begin
  return private.gestao_marcar_conta_por_email(p_email);
end;
$$;

revoke all on function public.gestao_marcar_conta_por_email(text) from public, anon, authenticated;
grant execute on function public.gestao_marcar_conta_por_email(text) to service_role;

do $$
begin
  if exists (select 1 from information_schema.schemata where schema_name = 'storage') then
    drop policy if exists gestao_logos_leitura on storage.objects;
    drop policy if exists gestao_logos_dono_select on storage.objects;
    create policy gestao_logos_dono_select
      on storage.objects for select
      to authenticated
      using (bucket_id = 'gestao-logos' and private.painel_sou_dono());
  end if;
end $$;
