-- Arquivo final para revisão. Aditivo. Não aplicar por este agente.
-- O prestador autenticado lê só o convite do próprio e-mail confirmado.
-- Não devolve e-mail, código de outra pessoa, nem dados de outros convites.
-- Não altera papéis, lançamentos, copias_conta nem painel_donos.
-- O papel gravado continua gerente ou equipe. O cliente mostra Gestor.

create or replace function private.gestao_meu_convite()
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  email_sessao text;
  convite public.gestao_convites%rowtype;
  empresa_nome text;
  equipe_nome text;
begin
  perform private.gestao_exigir_sessao();
  email_sessao := private.gestao_email();
  if email_sessao is null then
    raise exception 'email_nao_confirmado' using errcode = '42501';
  end if;
  select * into convite
  from public.gestao_convites
  where lower(btrim(email)) = email_sessao
    and status = 'rascunho'
    and expira_em >= now()
  order by criado_em desc
  limit 1;
  if not found then
    return jsonb_build_object('pendente', false);
  end if;
  select e.nome into empresa_nome
  from public.painel_empresas e
  where e.id = convite.empresa_id;
  select q.nome into equipe_nome
  from public.gestao_equipes q
  where q.id = convite.equipe_id
    and q.empresa_id = convite.empresa_id;
  return jsonb_build_object(
    'pendente', true,
    'codigo', convite.codigo,
    'empresa_nome', empresa_nome,
    'equipe_nome', coalesce(nullif(btrim(equipe_nome), ''), 'sem equipe')
  );
end;
$$;

revoke all on function private.gestao_meu_convite() from public, anon, authenticated;
grant execute on function private.gestao_meu_convite() to authenticated;

create or replace function public.gestao_meu_convite()
returns jsonb
language plpgsql
stable
security invoker
set search_path = ''
as $$
begin
  return private.gestao_meu_convite();
end;
$$;

revoke all on function public.gestao_meu_convite() from public, anon, authenticated;
grant execute on function public.gestao_meu_convite() to authenticated;
