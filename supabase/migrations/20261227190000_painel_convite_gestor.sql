-- Arquivo para revisão. Aditivo. Não aplicar por este agente.
-- O gestor autenticado lê só o convite de gerente do próprio e-mail confirmado.
-- Não altera papéis, lançamentos nem copias_conta.

create or replace function private.painel_meu_convite_gestor()
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  mail text;
  convite public.painel_convites%rowtype;
  empresa_nome text;
begin
  if auth.uid() is null then
    raise exception 'sessao_ausente' using errcode = '42501';
  end if;
  mail := private.painel_email_sessao();
  if mail is null then
    raise exception 'sessao_sem_email' using errcode = '42501';
  end if;
  select * into convite
  from public.painel_convites
  where painel_convites.email = mail
    and painel_convites.tipo = 'gerente'
    and painel_convites.status = 'rascunho'
  order by painel_convites.criado_em desc
  limit 1;
  if not found then
    return jsonb_build_object('pendente', false);
  end if;
  select e.nome into empresa_nome
  from public.painel_empresas e
  where e.id = convite.empresa_id;
  return jsonb_build_object(
    'pendente', true,
    'codigo', convite.codigo,
    'empresa_nome', empresa_nome
  );
end;
$$;

revoke all on function private.painel_meu_convite_gestor() from public, anon, authenticated;
grant execute on function private.painel_meu_convite_gestor() to authenticated;

create or replace function public.painel_meu_convite_gestor()
returns jsonb
language plpgsql
stable
security invoker
set search_path = ''
as $$
begin
  return private.painel_meu_convite_gestor();
end;
$$;

revoke all on function public.painel_meu_convite_gestor() from public, anon, authenticated;
grant execute on function public.painel_meu_convite_gestor() to authenticated;
