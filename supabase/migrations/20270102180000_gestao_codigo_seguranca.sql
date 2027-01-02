-- Arquivo para revisão. Aditivo. Não aplicar por este agente.
-- Fecha a tomada de conta pelo código de acesso.
-- O código só entra em conta criada por este fluxo. Conta já existente entra com Google.
-- Não há limite global que derrube o login de todo mundo.
-- O código vale 2 horas. O hash usa HMAC com segredo do servidor.
-- A reserva só vira uso depois da sessão. Não altera folhazero_v1.

create extension if not exists pgcrypto;

create table if not exists private.gestao_codigo_segredo (
  id boolean primary key default true check (id),
  segredo bytea not null
);

revoke all on table private.gestao_codigo_segredo from public, anon, authenticated;
alter table private.gestao_codigo_segredo enable row level security;

insert into private.gestao_codigo_segredo (id, segredo)
values (true, gen_random_bytes(32))
on conflict (id) do nothing;

create table if not exists private.gestao_contas_codigo (
  user_id uuid primary key,
  email text not null unique,
  criado_em timestamptz not null default now()
);

revoke all on table private.gestao_contas_codigo from public, anon, authenticated;
alter table private.gestao_contas_codigo enable row level security;

alter table private.gestao_codigos_acesso add column if not exists reservado_em timestamptz;
alter table private.gestao_codigos_acesso add column if not exists reserva_id uuid;

do $hmac$
declare
  ns text;
begin
  select n.nspname into ns
  from pg_catalog.pg_proc p
  join pg_catalog.pg_namespace n on n.oid = p.pronamespace
  where p.proname = 'hmac'
  order by case n.nspname when 'extensions' then 0 when 'public' then 1 else 2 end
  limit 1;
  if ns is null then
    raise exception 'hmac_ausente';
  end if;
  execute format($f$
    create or replace function private.gestao_hmac(p_dado text, p_chave bytea)
    returns text
    language sql
    immutable
    set search_path = ''
    as $fn$
      select encode(%I.hmac(convert_to(p_dado, 'UTF8'), p_chave, 'sha256'), 'hex');
    $fn$;
  $f$, ns);
end
$hmac$;

revoke all on function private.gestao_hmac(text, bytea) from public, anon, authenticated;

create or replace function private.gestao_hash_codigo(p_sal text, p_email text, p_codigo text)
returns text
language sql
stable
set search_path = ''
as $$
  select private.gestao_hmac(
    coalesce(p_sal, '') || ':' || lower(pg_catalog.btrim(coalesce(p_email, ''))) || ':' || pg_catalog.btrim(coalesce(p_codigo, '')),
    (select s.segredo from private.gestao_codigo_segredo s where s.id)
  );
$$;

revoke all on function private.gestao_hash_codigo(text, text, text) from public, anon, authenticated;

create or replace function private.gestao_papel_codigo(p_empresa uuid, p_email text)
returns text
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  email_limpo text;
begin
  email_limpo := private.gestao_email_limpo(p_email);
  if email_limpo = '' or p_empresa is null then
    return null;
  end if;
  if not exists (
    select 1 from public.painel_empresas e
    where e.id = p_empresa and e.status = 'ativo'
  ) then
    return null;
  end if;
  if exists (
    select 1 from public.painel_empresas e
    where e.id = p_empresa
      and e.status = 'ativo'
      and lower(pg_catalog.btrim(e.gerente_email)) = email_limpo
  ) then
    return 'gerente';
  end if;
  if exists (
    select 1 from public.painel_convites c
    where c.tipo = 'gerente'
      and c.status = 'rascunho'
      and c.empresa_id = p_empresa
      and lower(pg_catalog.btrim(c.email)) = email_limpo
  ) then
    return 'gerente';
  end if;
  if exists (
    select 1 from public.gestao_convites c
    where c.empresa_id = p_empresa
      and c.status in ('rascunho', 'aceito')
      and lower(pg_catalog.btrim(c.email)) = email_limpo
  ) then
    return 'equipe';
  end if;
  if exists (
    select 1
    from public.gestao_vinculos v
    join auth.users u on u.id = v.user_id
    where v.empresa_id = p_empresa
      and v.status in ('ativo', 'pendente_consentimento')
      and lower(pg_catalog.btrim(u.email)) = email_limpo
  ) then
    return 'equipe';
  end if;
  return null;
end;
$$;

revoke all on function private.gestao_papel_codigo(uuid, text) from public, anon, authenticated;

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
  if elegivel is distinct from 'criar' and elegivel is distinct from 'ok' then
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
  if elegivel is distinct from 'criar' and elegivel is distinct from 'ok' then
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
    'criar_conta', elegivel = 'criar'
  );
end;
$$;

revoke all on function private.gestao_reservar_codigo(text, text, text) from public, anon, authenticated;
grant usage on schema private to service_role;
grant execute on function private.gestao_reservar_codigo(text, text, text) to service_role;

create or replace function public.gestao_reservar_codigo(p_email text, p_codigo text, p_slug text)
returns jsonb
language plpgsql
security invoker
set search_path = ''
as $$
begin
  return private.gestao_reservar_codigo(p_email, p_codigo, p_slug);
end;
$$;

revoke all on function public.gestao_reservar_codigo(text, text, text) from public, anon, authenticated;
grant execute on function public.gestao_reservar_codigo(text, text, text) to service_role;

create or replace function private.gestao_confirmar_codigo(p_reserva uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
begin
  update private.gestao_codigos_acesso
  set usado_em = now(),
      reservado_em = null,
      reserva_id = null
  where reserva_id = p_reserva
    and usado_em is null
    and revogado_em is null;
  if not found then
    return jsonb_build_object('ok', false);
  end if;
  return jsonb_build_object('ok', true);
end;
$$;

revoke all on function private.gestao_confirmar_codigo(uuid) from public, anon, authenticated;
grant execute on function private.gestao_confirmar_codigo(uuid) to service_role;

create or replace function public.gestao_confirmar_codigo(p_reserva uuid)
returns jsonb
language plpgsql
security invoker
set search_path = ''
as $$
begin
  return private.gestao_confirmar_codigo(p_reserva);
end;
$$;

revoke all on function public.gestao_confirmar_codigo(uuid) from public, anon, authenticated;
grant execute on function public.gestao_confirmar_codigo(uuid) to service_role;

create or replace function private.gestao_liberar_codigo(p_reserva uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
begin
  update private.gestao_codigos_acesso
  set reservado_em = null,
      reserva_id = null
  where reserva_id = p_reserva
    and usado_em is null;
  return jsonb_build_object('ok', true);
end;
$$;

revoke all on function private.gestao_liberar_codigo(uuid) from public, anon, authenticated;
grant execute on function private.gestao_liberar_codigo(uuid) to service_role;

create or replace function public.gestao_liberar_codigo(p_reserva uuid)
returns jsonb
language plpgsql
security invoker
set search_path = ''
as $$
begin
  return private.gestao_liberar_codigo(p_reserva);
end;
$$;

revoke all on function public.gestao_liberar_codigo(uuid) from public, anon, authenticated;
grant execute on function public.gestao_liberar_codigo(uuid) to service_role;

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
  insert into private.gestao_contas_codigo (user_id, email)
  values (p_user, email_limpo)
  on conflict (user_id) do nothing;
  return jsonb_build_object('ok', true);
end;
$$;

revoke all on function private.gestao_marcar_conta_codigo(uuid, text) from public, anon, authenticated;
grant execute on function private.gestao_marcar_conta_codigo(uuid, text) to service_role;

create or replace function public.gestao_marcar_conta_codigo(p_user uuid, p_email text)
returns jsonb
language plpgsql
security invoker
set search_path = ''
as $$
begin
  return private.gestao_marcar_conta_codigo(p_user, p_email);
end;
$$;

revoke all on function public.gestao_marcar_conta_codigo(uuid, text) from public, anon, authenticated;
grant execute on function public.gestao_marcar_conta_codigo(uuid, text) to service_role;

-- O consumo antigo deixa de criar sessão. A Edge Function usa reserva e confirmação.
create or replace function private.gestao_consumir_codigo(p_email text, p_codigo text, p_slug text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
begin
  return jsonb_build_object('ok', false, 'motivo', 'invalido');
end;
$$;

revoke all on function public.gestao_consumir_codigo(text, text, text) from public, anon, authenticated, service_role;
revoke all on function private.gestao_consumir_codigo(text, text, text) from public, anon, authenticated, service_role;
