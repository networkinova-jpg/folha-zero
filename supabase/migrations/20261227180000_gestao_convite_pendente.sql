-- Arquivo só para revisão. Não aplicar nesta etapa.
-- Lê o convite pendente do e-mail da sessão e devolve equipe e empresa.
-- Não altera lançamentos, copias_conta nem painel_donos.

create or replace function private.gestao_meu_convite()
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  uid uuid;
  convite public.gestao_convites%rowtype;
  empresa_nome text;
  equipe_nome text;
begin
  uid := private.gestao_exigir_sessao();
  select * into convite
  from public.gestao_convites
  where email = private.gestao_email()
    and status = 'rascunho'
    and expira_em >= now()
  order by criado_em desc
  limit 1;
  if not found then
    return jsonb_build_object('pendente', false);
  end if;
  select e.nome into empresa_nome from public.painel_empresas e where e.id = convite.empresa_id;
  select q.nome into equipe_nome from public.gestao_equipes q where q.id = convite.equipe_id;
  return jsonb_build_object(
    'pendente', true,
    'codigo', convite.codigo,
    'empresa_nome', empresa_nome,
    'equipe_nome', coalesce(equipe_nome, 'sem equipe')
  );
end;
$$;

create or replace function public.gestao_meu_convite()
returns jsonb
language plpgsql
security invoker
set search_path = ''
as $$ begin return private.gestao_meu_convite(); end; $$;

revoke all on function private.gestao_meu_convite() from public, anon;
grant execute on function private.gestao_meu_convite() to authenticated;
revoke all on function public.gestao_meu_convite() from public, anon;
grant execute on function public.gestao_meu_convite() to authenticated;

create or replace function private.gestao_minha_posicao()
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  uid uuid;
  empresa uuid;
  empresa_nome text;
  equipe_nome text;
  ativas integer;
  linha public.gestao_vinculos%rowtype;
begin
  uid := private.gestao_exigir_sessao();
  select count(*) into ativas
  from public.painel_empresas
  where gerente_user_id = uid and status = 'ativo';
  if ativas > 1 then
    raise exception 'gerente_varias_empresas' using errcode = '23514';
  end if;
  select e.id, e.nome into empresa, empresa_nome
  from public.painel_empresas e
  where e.gerente_user_id = uid
  order by (e.status = 'ativo') desc, e.criado_em
  limit 1;
  if empresa is not null then
    return jsonb_build_object('papel', 'gerente', 'empresa_id', empresa, 'empresa_nome', empresa_nome);
  end if;
  select * into linha
  from public.gestao_vinculos
  where user_id = uid and status in ('ativo', 'pendente_consentimento')
  order by (status = 'ativo') desc
  limit 1;
  if not found then
    select * into linha
    from public.gestao_vinculos
    where user_id = uid and status = 'revogado'
    order by revogado_em desc nulls last
    limit 1;
  end if;
  if found then
    select e.nome into empresa_nome from public.painel_empresas e where e.id = linha.empresa_id;
    select q.nome into equipe_nome from public.gestao_equipes q where q.id = linha.equipe_id;
    return jsonb_build_object(
      'papel', 'prestador',
      'empresa_id', linha.empresa_id,
      'empresa_nome', empresa_nome,
      'equipe_nome', coalesce(equipe_nome, 'sem equipe'),
      'vinculo', linha.id,
      'status', linha.status
    );
  end if;
  return jsonb_build_object('papel', 'nenhum');
end;
$$;
