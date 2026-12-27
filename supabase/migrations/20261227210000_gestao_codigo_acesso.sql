-- Arquivo para revisão. Aditivo. Não aplicar por este agente.
-- Código de acesso do convite: 6 dígitos, uso único, 7 dias, preso ao e-mail.
-- O banco guarda só o hash. Não envia e-mail. Não altera folhazero_v1.

create table if not exists private.gestao_codigos_acesso (
  id uuid primary key default gen_random_uuid(),
  convite_id uuid not null references public.painel_convites (id),
  email text not null,
  codigo_hash text not null,
  expira_em timestamptz not null,
  usado_em timestamptz,
  tentativas integer not null default 0,
  bloqueado_ate timestamptz,
  criado_em timestamptz not null default now()
);

revoke all on table private.gestao_codigos_acesso from public, anon, authenticated;

create or replace function private.gestao_hash_codigo(p_email text, p_codigo text)
returns text
language sql
immutable
set search_path = ''
as $$
  select encode(sha256(convert_to(lower(pg_catalog.btrim(coalesce(p_email, ''))) || ':' || pg_catalog.btrim(coalesce(p_codigo, '')), 'UTF8')), 'hex');
$$;

revoke all on function private.gestao_hash_codigo(text, text) from public, anon, authenticated;

create or replace function private.painel_gerar_codigo_acesso(p_convite uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  convite public.painel_convites%rowtype;
  codigo text;
  novo_hash text;
begin
  perform private.painel_exigir_dono();
  select * into convite from public.painel_convites where id = p_convite;
  if not found then
    raise exception 'convite_ausente' using errcode = '22023';
  end if;
  update private.gestao_codigos_acesso
  set usado_em = coalesce(usado_em, now())
  where convite_id = p_convite and usado_em is null;
  codigo := lpad((floor(random() * 1000000))::int::text, 6, '0');
  novo_hash := private.gestao_hash_codigo(convite.email, codigo);
  insert into private.gestao_codigos_acesso (convite_id, email, codigo_hash, expira_em)
  values (p_convite, lower(pg_catalog.btrim(convite.email)), novo_hash, now() + interval '7 days');
  return jsonb_build_object(
    'ok', true,
    'codigo', codigo,
    'email', lower(pg_catalog.btrim(convite.email)),
    'expira_em', (now() + interval '7 days')
  );
end;
$$;

revoke all on function private.painel_gerar_codigo_acesso(uuid) from public, anon, authenticated;
grant execute on function private.painel_gerar_codigo_acesso(uuid) to authenticated;

create or replace function public.painel_gerar_codigo_acesso(p_convite uuid)
returns jsonb
language plpgsql
security invoker
set search_path = ''
as $$
begin
  return private.painel_gerar_codigo_acesso(p_convite);
end;
$$;

revoke all on function public.painel_gerar_codigo_acesso(uuid) from public, anon, authenticated;
grant execute on function public.painel_gerar_codigo_acesso(uuid) to authenticated;

create or replace function private.gestao_consumir_codigo(p_email text, p_codigo text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  linha private.gestao_codigos_acesso%rowtype;
  email_limpo text;
  codigo_limpo text;
begin
  email_limpo := lower(pg_catalog.btrim(coalesce(p_email, '')));
  codigo_limpo := pg_catalog.btrim(coalesce(p_codigo, ''));
  if email_limpo = '' or codigo_limpo !~ '^[0-9]{6}$' then
    return jsonb_build_object('ok', false, 'motivo', 'invalido');
  end if;
  select * into linha
  from private.gestao_codigos_acesso
  where email = email_limpo
  order by criado_em desc
  limit 1
  for update;
  if not found then
    return jsonb_build_object('ok', false, 'motivo', 'invalido');
  end if;
  if linha.bloqueado_ate is not null and linha.bloqueado_ate > now() then
    return jsonb_build_object('ok', false, 'motivo', 'bloqueado');
  end if;
  if linha.usado_em is not null then
    return jsonb_build_object('ok', false, 'motivo', 'usado');
  end if;
  if linha.expira_em <= now() then
    return jsonb_build_object('ok', false, 'motivo', 'expirado');
  end if;
  if linha.codigo_hash is distinct from private.gestao_hash_codigo(email_limpo, codigo_limpo) then
    update private.gestao_codigos_acesso
    set tentativas = tentativas + 1,
        bloqueado_ate = case when tentativas + 1 >= 5 then now() + interval '15 minutes' else bloqueado_ate end
    where id = linha.id;
    return jsonb_build_object('ok', false, 'motivo', case when linha.tentativas + 1 >= 5 then 'bloqueado' else 'invalido' end);
  end if;
  update private.gestao_codigos_acesso
  set usado_em = now(), tentativas = 0, bloqueado_ate = null
  where id = linha.id;
  return jsonb_build_object('ok', true, 'email', email_limpo);
end;
$$;

revoke all on function private.gestao_consumir_codigo(text, text) from public, anon, authenticated;
grant usage on schema private to service_role;
grant execute on function private.gestao_consumir_codigo(text, text) to service_role;

create or replace function public.gestao_consumir_codigo(p_email text, p_codigo text)
returns jsonb
language plpgsql
security invoker
set search_path = ''
as $$
begin
  return private.gestao_consumir_codigo(p_email, p_codigo);
end;
$$;

revoke all on function public.gestao_consumir_codigo(text, text) from public, anon, authenticated;
grant execute on function public.gestao_consumir_codigo(text, text) to service_role;
