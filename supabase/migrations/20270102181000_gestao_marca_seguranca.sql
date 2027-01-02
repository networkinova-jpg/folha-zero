-- Arquivo para revisão. Aditivo. Não aplicar por este agente.
-- A leitura anônima da marca continua devolvendo só nome, logo e cor.
-- anon não recebe USAGE no schema private.
-- O caminho do logo não aceita '..'. O bucket público não lista arquivos.
-- Dá para remover o logo e voltar à cor padrão.
-- Empresa arquivada não expõe marca nem aceita código.

revoke usage on schema private from anon;
revoke all on function private.gestao_marca_por_slug(text) from anon;

create or replace function public.gestao_marca_por_slug(p_slug text)
returns jsonb
language plpgsql
stable
security definer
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
  logo_novo text;
  cor_nova text;
begin
  perform private.painel_exigir_dono();
  if p_empresa is null then
    raise exception 'empresa_ausente' using errcode = '22023';
  end if;
  select slug, logo_path, cor into slug_atual, logo_novo, cor_nova
  from public.painel_empresas
  where id = p_empresa and status is distinct from 'arquivada';
  if slug_atual is null then
    raise exception 'empresa_ausente' using errcode = '22023';
  end if;
  if p_logo_path is not null then
    logo_limpo := nullif(pg_catalog.btrim(p_logo_path), '');
    if logo_limpo is not null and logo_limpo !~ '^[a-z0-9]+(?:-[a-z0-9]+)*/logo\.(png|jpg|jpeg|webp)$' then
      raise exception 'logo_invalido' using errcode = '22023';
    end if;
    logo_novo := logo_limpo;
  end if;
  if p_cor is not null then
    cor_limpa := nullif(pg_catalog.btrim(p_cor), '');
    if cor_limpa is not null and cor_limpa !~ '^#[0-9A-Fa-f]{6}$' then
      raise exception 'cor_invalida' using errcode = '22023';
    end if;
    cor_nova := cor_limpa;
  end if;
  update public.painel_empresas
  set logo_path = logo_novo,
      cor = cor_nova
  where id = p_empresa;
  return jsonb_build_object('ok', true, 'slug', slug_atual);
end;
$$;

do $$
begin
  if exists (select 1 from information_schema.schemata where schema_name = 'storage') then
    drop policy if exists gestao_logos_leitura on storage.objects;
  end if;
end $$;
