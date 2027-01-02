-- Arquivo para revisão. Aditivo. Não aplicar por este agente.
-- Marca da Gestão por empresa: slug estável, logo e cor de destaque.
-- A empresa contribui só o logo e a cor. O restante continua Folha Zero.
-- Não altera copias_conta, lançamentos nem folhazero_v1.
--
-- Exceção documentada de leitura anônima:
-- A tela de entrada da Gestão precisa mostrar nome, logo e cor antes do login.
-- public.gestao_marca_por_slug devolve só esses três campos.
-- Não devolve id da empresa, slug interno extra, e-mail, convite nem dado de pessoa.
-- Não lista empresas. Quem não tem o slug não descobre as outras empresas.

alter table public.painel_empresas add column if not exists slug text;
alter table public.painel_empresas add column if not exists logo_path text;
alter table public.painel_empresas add column if not exists cor text;

create or replace function private.painel_slug_empresa(p_nome text)
returns text
language sql
immutable
set search_path = ''
as $$
  select trim(both '-' from regexp_replace(
    translate(lower(pg_catalog.btrim(coalesce(p_nome, ''))),
      'áàâãäéèêëíìîïóòôõöúùûüçñ',
      'aaaaaeeeeiiiiooooouuuucn'),
    '[^a-z0-9]+', '-', 'g'));
$$;

revoke all on function private.painel_slug_empresa(text) from public, anon, authenticated;

do $$
declare
  linha record;
  base text;
  candidato text;
  n int;
begin
  for linha in
    select id, nome from public.painel_empresas where slug is null or btrim(slug) = ''
  loop
    base := private.painel_slug_empresa(linha.nome);
    if base is null or base = '' then base := 'empresa'; end if;
    candidato := base;
    n := 2;
    while exists (select 1 from public.painel_empresas e where e.slug = candidato and e.id <> linha.id) loop
      candidato := base || '-' || n::text;
      n := n + 1;
    end loop;
    update public.painel_empresas set slug = candidato where id = linha.id;
  end loop;
end $$;

alter table public.painel_empresas alter column slug set not null;

create or replace function private.painel_empresas_preencher_slug()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  base text;
  candidato text;
  n int;
begin
  if new.slug is null or pg_catalog.btrim(new.slug) = '' then
    base := private.painel_slug_empresa(new.nome);
    if base is null or base = '' then base := 'empresa'; end if;
    candidato := base;
    n := 2;
    while exists (
      select 1 from public.painel_empresas e
      where e.slug = candidato and e.id is distinct from new.id
    ) loop
      candidato := base || '-' || n::text;
      n := n + 1;
    end loop;
    new.slug := candidato;
  end if;
  return new;
end;
$$;

revoke all on function private.painel_empresas_preencher_slug() from public, anon, authenticated;

drop trigger if exists painel_empresas_slug_padrao on public.painel_empresas;
create trigger painel_empresas_slug_padrao
before insert or update of nome, slug on public.painel_empresas
for each row execute procedure private.painel_empresas_preencher_slug();

do $$
begin
  if not exists (
    select 1 from pg_constraint where conname = 'painel_empresas_slug_unico'
  ) then
    alter table public.painel_empresas
      add constraint painel_empresas_slug_unico unique (slug);
  end if;
  if not exists (
    select 1 from pg_constraint where conname = 'painel_empresas_slug_formato'
  ) then
    alter table public.painel_empresas
      add constraint painel_empresas_slug_formato
      check (slug ~ '^[a-z0-9]+(?:-[a-z0-9]+)*$');
  end if;
  if not exists (
    select 1 from pg_constraint where conname = 'painel_empresas_cor_formato'
  ) then
    alter table public.painel_empresas
      add constraint painel_empresas_cor_formato
      check (cor is null or cor ~ '^#[0-9A-Fa-f]{6}$');
  end if;
end $$;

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

create or replace function private.painel_gravar_marca(
  p_empresa uuid,
  p_logo_path text,
  p_cor text
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  logo_limpo text;
  cor_limpa text;
  slug_atual text;
begin
  perform private.painel_exigir_dono();
  if p_empresa is null then
    raise exception 'empresa_ausente' using errcode = '22023';
  end if;
  select slug into slug_atual from public.painel_empresas where id = p_empresa;
  if slug_atual is null then
    raise exception 'empresa_ausente' using errcode = '22023';
  end if;
  logo_limpo := nullif(pg_catalog.btrim(coalesce(p_logo_path, '')), '');
  if logo_limpo is not null and logo_limpo !~ '^[a-z0-9/_ .-]+$' then
    raise exception 'logo_invalido' using errcode = '22023';
  end if;
  cor_limpa := nullif(pg_catalog.btrim(coalesce(p_cor, '')), '');
  if cor_limpa is not null and cor_limpa !~ '^#[0-9A-Fa-f]{6}$' then
    raise exception 'cor_invalida' using errcode = '22023';
  end if;
  update public.painel_empresas
  set logo_path = coalesce(logo_limpo, logo_path),
      cor = coalesce(cor_limpa, cor)
  where id = p_empresa;
  return jsonb_build_object('ok', true, 'slug', slug_atual);
end;
$$;

revoke all on function private.painel_gravar_marca(uuid, text, text) from public, anon, authenticated;
grant execute on function private.painel_gravar_marca(uuid, text, text) to authenticated;

create or replace function public.painel_gravar_marca(
  p_empresa uuid,
  p_logo_path text,
  p_cor text
)
returns jsonb
language plpgsql
security invoker
set search_path = ''
as $$
begin
  return private.painel_gravar_marca(p_empresa, p_logo_path, p_cor);
end;
$$;

revoke all on function public.painel_gravar_marca(uuid, text, text) from public, anon, authenticated;
grant execute on function public.painel_gravar_marca(uuid, text, text) to authenticated;

-- Leitura pública da marca. Anon pode executar só esta função.
-- O retorno tem apenas nome, logo_url e cor. Sem id, sem e-mail, sem pessoa.
create or replace function private.gestao_marca_por_slug(p_slug text)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  linha public.painel_empresas%rowtype;
  slug_limpo text;
begin
  slug_limpo := private.painel_slug_empresa(p_slug);
  if slug_limpo is null or slug_limpo = '' then
    return null;
  end if;
  select * into linha
  from public.painel_empresas
  where slug = slug_limpo
    and status = 'ativo'
    and private.painel_nome_empresa(nome) <> 'inova blindagem';
  if not found then
    return null;
  end if;
  return jsonb_build_object(
    'nome', linha.nome,
    'logo_url', case
      when linha.logo_path is null or btrim(linha.logo_path) = '' then null
      else 'gestao-logos/' || linha.logo_path
    end,
    'cor', coalesce(linha.cor, '#0f5c4a')
  );
end;
$$;

revoke all on function private.gestao_marca_por_slug(text) from public, anon, authenticated;
grant usage on schema private to anon;
grant execute on function private.gestao_marca_por_slug(text) to anon, authenticated;

create or replace function public.gestao_marca_por_slug(p_slug text)
returns jsonb
language plpgsql
stable
security invoker
set search_path = ''
as $$
begin
  return private.gestao_marca_por_slug(p_slug);
end;
$$;

revoke all on function public.gestao_marca_por_slug(text) from public;
grant execute on function public.gestao_marca_por_slug(text) to anon, authenticated;

create or replace function private.gestao_minha_marca()
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  uid uuid;
  linha public.painel_empresas%rowtype;
begin
  uid := private.gestao_exigir_sessao();
  select e.* into linha
  from public.painel_empresas e
  where e.status = 'ativo'
    and (
      e.gerente_user_id = uid
      or exists (
        select 1 from public.gestao_vinculos v
        where v.empresa_id = e.id and v.user_id = uid and v.status in ('ativo', 'pendente_consentimento')
      )
    )
  order by e.nome
  limit 1;
  if not found then
    return null;
  end if;
  return jsonb_build_object(
    'slug', linha.slug,
    'nome', linha.nome,
    'logo_url', case
      when linha.logo_path is null or btrim(linha.logo_path) = '' then null
      else 'gestao-logos/' || linha.logo_path
    end,
    'cor', coalesce(linha.cor, '#0f5c4a')
  );
end;
$$;

revoke all on function private.gestao_minha_marca() from public, anon, authenticated;
grant execute on function private.gestao_minha_marca() to authenticated;

create or replace function public.gestao_minha_marca()
returns jsonb
language plpgsql
stable
security invoker
set search_path = ''
as $$
begin
  return private.gestao_minha_marca();
end;
$$;

revoke all on function public.gestao_minha_marca() from public, anon, authenticated;
grant execute on function public.gestao_minha_marca() to authenticated;

do $$
begin
  if exists (select 1 from information_schema.schemata where schema_name = 'storage') then
    insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
    values (
      'gestao-logos',
      'gestao-logos',
      true,
      307200,
      array['image/png', 'image/jpeg', 'image/webp']
    )
    on conflict (id) do update
      set public = excluded.public,
          file_size_limit = excluded.file_size_limit,
          allowed_mime_types = excluded.allowed_mime_types;

    drop policy if exists gestao_logos_leitura on storage.objects;
    create policy gestao_logos_leitura
      on storage.objects for select
      to anon, authenticated
      using (bucket_id = 'gestao-logos');

    drop policy if exists gestao_logos_dono_insert on storage.objects;
    create policy gestao_logos_dono_insert
      on storage.objects for insert
      to authenticated
      with check (bucket_id = 'gestao-logos' and private.painel_sou_dono());

    drop policy if exists gestao_logos_dono_update on storage.objects;
    create policy gestao_logos_dono_update
      on storage.objects for update
      to authenticated
      using (bucket_id = 'gestao-logos' and private.painel_sou_dono())
      with check (bucket_id = 'gestao-logos' and private.painel_sou_dono());

    drop policy if exists gestao_logos_dono_delete on storage.objects;
    create policy gestao_logos_dono_delete
      on storage.objects for delete
      to authenticated
      using (bucket_id = 'gestao-logos' and private.painel_sou_dono());
  end if;
end $$;
