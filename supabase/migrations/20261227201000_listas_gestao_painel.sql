-- Arquivo para revisão. Aditivo. Não aplicar sem autorização do proprietário.
-- Não altera dados nem permissões das tabelas.

create or replace function private.gestao_listar_equipes_convites(p_empresa uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  perform private.gestao_exigir_sessao();
  if not private.gestao_sou_gerente(p_empresa) then
    raise exception 'nao_gerente' using errcode = '42501';
  end if;
  return jsonb_build_object(
    'equipes', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', q.id, 'nome', q.nome, 'status', q.status
      ) order by q.criado_em, q.id)
      from public.gestao_equipes q
      where q.empresa_id = p_empresa
    ), '[]'::jsonb),
    'convites', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', c.id,
        'email', c.email,
        'equipe_id', c.equipe_id,
        'status', case when c.status = 'rascunho' and c.expira_em < now() then 'expirado' else c.status end,
        'codigo', case when c.status = 'rascunho' and (c.expira_em is null or c.expira_em >= now()) then c.codigo else null end
      ) order by c.criado_em desc, c.id)
      from public.gestao_convites c
      where c.empresa_id = p_empresa
    ), '[]'::jsonb)
  );
end;
$$;

create or replace function public.gestao_listar_equipes_convites(p_empresa uuid)
returns jsonb
language plpgsql
stable
security invoker
set search_path = ''
as $$
begin
  return private.gestao_listar_equipes_convites(p_empresa);
end;
$$;

create or replace function private.painel_listar_usuarios_ativos()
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
      'email', lower(btrim(u.email)),
      'papel', coalesce(nullif(concat_ws(', ',
        case when exists (select 1 from private.painel_donos d where d.user_id = u.id and d.ativo) then 'Dono' end,
        case when exists (select 1 from public.painel_empresas e where e.gerente_user_id = u.id)
               or pc.tipo = 'gerente' then 'Gestor' end,
        case when exists (select 1 from public.gestao_vinculos v where v.user_id = u.id and v.status <> 'revogado') then 'Prestador' end
      ), ''), case when pc.tipo = 'avulso' then 'Prestador avulso' else 'Usuário' end),
      'empresa', coalesce((
        select string_agg(x.nome, ', ' order by x.nome)
        from (
          select distinct e.nome
          from public.painel_empresas e
          where e.id = pc.empresa_id
             or e.gerente_user_id = u.id
             or exists (
               select 1 from public.gestao_vinculos v
               where v.user_id = u.id and v.empresa_id = e.id and v.status <> 'revogado'
             )
        ) x
      ), 'Sem empresa'),
      'ultimo_acesso', greatest(u.last_sign_in_at, c.atualizado_em)
    ) order by lower(btrim(u.email)), u.id)
    from auth.users u
    left join public.painel_contas pc on pc.user_id = u.id
    left join public.copias_conta c on c.owner_id = u.id
    where private.painel_usuario_ativo(u.id)
  ), '[]'::jsonb);
end;
$$;

create or replace function public.painel_listar_usuarios_ativos()
returns jsonb
language plpgsql
stable
security invoker
set search_path = ''
as $$
begin
  return private.painel_listar_usuarios_ativos();
end;
$$;

create or replace function private.painel_minha_situacao_gestor()
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  mail text;
  pedido public.painel_pedidos%rowtype;
  convite jsonb;
  nome_empresa text;
begin
  if auth.uid() is null then
    raise exception 'sessao_ausente' using errcode = '42501';
  end if;
  mail := private.painel_email_sessao();
  if mail is null then
    raise exception 'sessao_sem_email' using errcode = '42501';
  end if;
  select p.* into pedido
  from public.painel_pedidos p
  where p.user_id = auth.uid() and p.tipo = 'empresa'
  order by p.criado_em desc
  limit 1;
  if found and pedido.status = 'pendente' then
    select e.nome into nome_empresa from public.painel_empresas e where e.id = pedido.empresa_id;
    return jsonb_build_object('situacao', 'aguardando', 'empresa_nome', nome_empresa);
  end if;
  convite := private.painel_meu_convite_gestor();
  if convite ->> 'pendente' = 'true' then
    return jsonb_build_object(
      'situacao', 'convite',
      'codigo', convite ->> 'codigo',
      'empresa_nome', convite ->> 'empresa_nome'
    );
  end if;
  if pedido.id is not null and pedido.status = 'recusado' then
    select e.nome into nome_empresa from public.painel_empresas e where e.id = pedido.empresa_id;
    return jsonb_build_object('situacao', 'recusado', 'empresa_nome', nome_empresa);
  end if;
  return jsonb_build_object('situacao', 'nenhum');
end;
$$;

create or replace function public.painel_minha_situacao_gestor()
returns jsonb
language plpgsql
stable
security invoker
set search_path = ''
as $$
begin
  return private.painel_minha_situacao_gestor();
end;
$$;

revoke all on function private.gestao_listar_equipes_convites(uuid), public.gestao_listar_equipes_convites(uuid),
  private.painel_listar_usuarios_ativos(), public.painel_listar_usuarios_ativos(),
  private.painel_minha_situacao_gestor(), public.painel_minha_situacao_gestor()
  from public, anon, authenticated, service_role;
grant execute on function private.gestao_listar_equipes_convites(uuid), public.gestao_listar_equipes_convites(uuid),
  private.painel_listar_usuarios_ativos(), public.painel_listar_usuarios_ativos(),
  private.painel_minha_situacao_gestor(), public.painel_minha_situacao_gestor()
  to authenticated;

notify pgrst, 'reload schema';
