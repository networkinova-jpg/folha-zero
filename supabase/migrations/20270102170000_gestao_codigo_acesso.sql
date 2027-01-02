-- Arquivo para revisão. Aditivo. Não aplicar por este agente.
-- Código de acesso da Gestão: 6 dígitos, uso único, 24 horas, preso ao e-mail e à empresa.
-- O banco guarda só o hash com sal. Não envia e-mail. Não altera folhazero_v1.
-- Só o Dono ou o gestor da empresa emitem. O código não troca de empresa nem sobe papel.

create table if not exists private.gestao_codigos_acesso (
  id uuid primary key default gen_random_uuid(),
  empresa_id uuid not null references public.painel_empresas (id),
  email text not null,
  papel text not null check (papel in ('gerente', 'equipe')),
  codigo_hash text not null,
  codigo_sal text not null,
  expira_em timestamptz not null,
  usado_em timestamptz,
  revogado_em timestamptz,
  tentativas integer not null default 0,
  bloqueado_ate timestamptz,
  criado_por uuid,
  criado_em timestamptz not null default now()
);

create index if not exists gestao_codigos_acesso_email_idx
  on private.gestao_codigos_acesso (email, empresa_id, criado_em desc);

revoke all on table private.gestao_codigos_acesso from public, anon, authenticated;
alter table private.gestao_codigos_acesso enable row level security;

create table if not exists private.gestao_codigo_limites (
  chave text primary key,
  janela_inicio timestamptz not null default now(),
  falhas integer not null default 0,
  bloqueado_ate timestamptz
);

revoke all on table private.gestao_codigo_limites from public, anon, authenticated;
alter table private.gestao_codigo_limites enable row level security;

create or replace function private.gestao_codigo_seis()
returns text
language plpgsql
volatile
set search_path = ''
as $$
declare
  bruto bytea;
  n bigint;
begin
  loop
    bruto := decode(substr(replace(pg_catalog.gen_random_uuid()::text, '-', ''), 1, 8), 'hex');
    n := (pg_catalog.get_byte(bruto, 0)::bigint << 24)
      + (pg_catalog.get_byte(bruto, 1)::bigint << 16)
      + (pg_catalog.get_byte(bruto, 2)::bigint << 8)
      + pg_catalog.get_byte(bruto, 3)::bigint;
    if n < 4294000000 then
      return pg_catalog.lpad((n % 1000000)::text, 6, '0');
    end if;
  end loop;
end;
$$;

revoke all on function private.gestao_codigo_seis() from public, anon, authenticated;

create or replace function private.gestao_hash_codigo(p_sal text, p_email text, p_codigo text)
returns text
language sql
immutable
set search_path = ''
as $$
  select encode(sha256(convert_to(
    coalesce(p_sal, '') || ':' || lower(pg_catalog.btrim(coalesce(p_email, ''))) || ':' || pg_catalog.btrim(coalesce(p_codigo, '')),
    'UTF8')), 'hex');
$$;

revoke all on function private.gestao_hash_codigo(text, text, text) from public, anon, authenticated;

create or replace function private.gestao_email_limpo(p_email text)
returns text
language sql
immutable
set search_path = ''
as $$
  select lower(pg_catalog.btrim(coalesce(p_email, '')));
$$;

revoke all on function private.gestao_email_limpo(text) from public, anon, authenticated;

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
      and c.status in ('rascunho', 'aceito')
      and lower(pg_catalog.btrim(c.email)) = email_limpo
      and (
        c.empresa_id = p_empresa
        or exists (
          select 1 from public.painel_empresas e
          where e.id = p_empresa and lower(pg_catalog.btrim(e.gerente_email)) = email_limpo
        )
      )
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

create or replace function private.gestao_limite_estourado(p_chave text, p_teto integer)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  linha private.gestao_codigo_limites%rowtype;
begin
  select * into linha from private.gestao_codigo_limites where chave = p_chave for update;
  if not found then
    return false;
  end if;
  if linha.bloqueado_ate is not null and linha.bloqueado_ate > now() then
    return true;
  end if;
  if linha.janela_inicio > now() - interval '15 minutes' and linha.falhas >= p_teto then
    return true;
  end if;
  return false;
end;
$$;

revoke all on function private.gestao_limite_estourado(text, integer) from public, anon, authenticated;

create or replace function private.gestao_limite_falha(p_chave text, p_teto integer)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  linha private.gestao_codigo_limites%rowtype;
begin
  insert into private.gestao_codigo_limites (chave, janela_inicio, falhas)
  values (p_chave, now(), 0)
  on conflict (chave) do nothing;
  select * into linha from private.gestao_codigo_limites where chave = p_chave for update;
  if linha.janela_inicio <= now() - interval '15 minutes' then
    linha.janela_inicio := now();
    linha.falhas := 0;
    linha.bloqueado_ate := null;
  end if;
  linha.falhas := linha.falhas + 1;
  if linha.falhas >= p_teto then
    linha.bloqueado_ate := now() + interval '15 minutes';
  end if;
  update private.gestao_codigo_limites
  set janela_inicio = linha.janela_inicio,
      falhas = linha.falhas,
      bloqueado_ate = linha.bloqueado_ate
  where chave = p_chave;
end;
$$;

revoke all on function private.gestao_limite_falha(text, integer) from public, anon, authenticated;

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
  update private.gestao_codigos_acesso
  set revogado_em = coalesce(revogado_em, now())
  where empresa_id = p_empresa
    and email = email_limpo
    and usado_em is null
    and revogado_em is null;
  codigo := private.gestao_codigo_seis();
  sal := encode(sha256(convert_to(pg_catalog.gen_random_uuid()::text || pg_catalog.clock_timestamp()::text, 'UTF8')), 'hex');
  validade := now() + interval '24 hours';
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

create or replace function private.painel_gerar_codigo_acesso(p_empresa uuid, p_email text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform private.painel_exigir_dono();
  return private.gestao_emitir_codigo(p_empresa, p_email);
end;
$$;

revoke all on function private.painel_gerar_codigo_acesso(uuid, text) from public, anon, authenticated;
grant execute on function private.painel_gerar_codigo_acesso(uuid, text) to authenticated;

create or replace function public.painel_gerar_codigo_acesso(p_empresa uuid, p_email text)
returns jsonb
language plpgsql
security invoker
set search_path = ''
as $$
begin
  return private.painel_gerar_codigo_acesso(p_empresa, p_email);
end;
$$;

revoke all on function public.painel_gerar_codigo_acesso(uuid, text) from public, anon, authenticated;
grant execute on function public.painel_gerar_codigo_acesso(uuid, text) to authenticated;

create or replace function private.gestao_gerar_codigo_acesso(p_empresa uuid, p_email text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform private.gestao_exigir_sessao();
  if not private.gestao_sou_gerente(p_empresa) then
    raise exception 'nao_gerente' using errcode = '42501';
  end if;
  return private.gestao_emitir_codigo(p_empresa, p_email);
end;
$$;

revoke all on function private.gestao_gerar_codigo_acesso(uuid, text) from public, anon, authenticated;
grant execute on function private.gestao_gerar_codigo_acesso(uuid, text) to authenticated;

create or replace function public.gestao_gerar_codigo_acesso(p_empresa uuid, p_email text)
returns jsonb
language plpgsql
security invoker
set search_path = ''
as $$
begin
  return private.gestao_gerar_codigo_acesso(p_empresa, p_email);
end;
$$;

revoke all on function public.gestao_gerar_codigo_acesso(uuid, text) from public, anon, authenticated;
grant execute on function public.gestao_gerar_codigo_acesso(uuid, text) to authenticated;

create or replace function private.gestao_revogar_codigo_acesso(p_empresa uuid, p_email text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  email_limpo text;
begin
  email_limpo := private.gestao_email_limpo(p_email);
  update private.gestao_codigos_acesso
  set revogado_em = coalesce(revogado_em, now())
  where empresa_id = p_empresa
    and email = email_limpo
    and usado_em is null
    and revogado_em is null;
  return jsonb_build_object('ok', true);
end;
$$;

revoke all on function private.gestao_revogar_codigo_acesso(uuid, text) from public, anon, authenticated;

create or replace function private.painel_revogar_codigo_acesso(p_empresa uuid, p_email text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform private.painel_exigir_dono();
  return private.gestao_revogar_codigo_acesso(p_empresa, p_email);
end;
$$;

revoke all on function private.painel_revogar_codigo_acesso(uuid, text) from public, anon, authenticated;
grant execute on function private.painel_revogar_codigo_acesso(uuid, text) to authenticated;

create or replace function public.painel_revogar_codigo_acesso(p_empresa uuid, p_email text)
returns jsonb
language plpgsql
security invoker
set search_path = ''
as $$
begin
  return private.painel_revogar_codigo_acesso(p_empresa, p_email);
end;
$$;

revoke all on function public.painel_revogar_codigo_acesso(uuid, text) from public, anon, authenticated;
grant execute on function public.painel_revogar_codigo_acesso(uuid, text) to authenticated;

create or replace function private.gestao_revogar_codigo_gestor(p_empresa uuid, p_email text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform private.gestao_exigir_sessao();
  if not private.gestao_sou_gerente(p_empresa) then
    raise exception 'nao_gerente' using errcode = '42501';
  end if;
  return private.gestao_revogar_codigo_acesso(p_empresa, p_email);
end;
$$;

revoke all on function private.gestao_revogar_codigo_gestor(uuid, text) from public, anon, authenticated;
grant execute on function private.gestao_revogar_codigo_gestor(uuid, text) to authenticated;

create or replace function public.gestao_revogar_codigo_acesso(p_empresa uuid, p_email text)
returns jsonb
language plpgsql
security invoker
set search_path = ''
as $$
begin
  return private.gestao_revogar_codigo_gestor(p_empresa, p_email);
end;
$$;

revoke all on function public.gestao_revogar_codigo_acesso(uuid, text) from public, anon, authenticated;
grant execute on function public.gestao_revogar_codigo_acesso(uuid, text) to authenticated;

create or replace function private.gestao_consumir_codigo(p_email text, p_codigo text, p_slug text)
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
begin
  email_limpo := private.gestao_email_limpo(p_email);
  codigo_limpo := pg_catalog.btrim(coalesce(p_codigo, ''));
  slug_limpo := private.painel_slug_empresa(p_slug);
  if private.gestao_limite_estourado('geral', 40) then
    return jsonb_build_object('ok', false, 'motivo', 'bloqueado');
  end if;
  if email_limpo <> '' and private.gestao_limite_estourado('email:' || email_limpo, 5) then
    return jsonb_build_object('ok', false, 'motivo', 'bloqueado');
  end if;
  if email_limpo = '' or codigo_limpo !~ '^[0-9]{6}$' then
    perform private.gestao_limite_falha('geral', 40);
    if email_limpo <> '' then perform private.gestao_limite_falha('email:' || email_limpo, 5); end if;
    return jsonb_build_object('ok', false, 'motivo', 'invalido');
  end if;
  if slug_limpo is not null and slug_limpo <> '' then
    select id into empresa
    from public.painel_empresas
    where slug = slug_limpo and status = 'ativo';
    if empresa is null then
      perform private.gestao_limite_falha('geral', 40);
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
    perform private.gestao_limite_falha('geral', 40);
    perform private.gestao_limite_falha('email:' || email_limpo, 5);
    return jsonb_build_object('ok', false, 'motivo', 'invalido');
  end if;
  if linha.bloqueado_ate is not null and linha.bloqueado_ate > now() then
    return jsonb_build_object('ok', false, 'motivo', 'bloqueado');
  end if;
  if linha.expira_em <= now() then
    perform private.gestao_limite_falha('geral', 40);
    perform private.gestao_limite_falha('email:' || email_limpo, 5);
    return jsonb_build_object('ok', false, 'motivo', 'invalido');
  end if;
  if linha.codigo_hash is distinct from private.gestao_hash_codigo(linha.codigo_sal, email_limpo, codigo_limpo) then
    update private.gestao_codigos_acesso
    set tentativas = tentativas + 1,
        bloqueado_ate = case when tentativas + 1 >= 5 then now() + interval '15 minutes' else bloqueado_ate end
    where id = linha.id;
    perform private.gestao_limite_falha('geral', 40);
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
  update private.gestao_codigos_acesso
  set usado_em = now(), tentativas = 0, bloqueado_ate = null
  where id = linha.id;
  return jsonb_build_object('ok', true, 'email', email_limpo);
end;
$$;

revoke all on function private.gestao_consumir_codigo(text, text, text) from public, anon, authenticated;
grant usage on schema private to service_role;
grant execute on function private.gestao_consumir_codigo(text, text, text) to service_role;

create or replace function public.gestao_consumir_codigo(p_email text, p_codigo text, p_slug text)
returns jsonb
language plpgsql
security invoker
set search_path = ''
as $$
begin
  return private.gestao_consumir_codigo(p_email, p_codigo, p_slug);
end;
$$;

revoke all on function public.gestao_consumir_codigo(text, text, text) from public, anon, authenticated;
grant execute on function public.gestao_consumir_codigo(text, text, text) to service_role;
