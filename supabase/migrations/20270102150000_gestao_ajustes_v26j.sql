-- Arquivo para revisão. Aditivo e compatível com o frontend atual.
-- Não aplicar sem autorização do proprietário.
-- Não apaga lançamentos, copias_conta, empresas, convites nem fichas já gravadas.
-- Não altera políticas abertas: as tabelas continuam com RLS e sem GRANT para anon/authenticated.
-- Funções novas: private SECURITY DEFINER com search_path vazio; public SECURITY INVOKER.

-- Nome visível do prestador: conta do painel, metadados do Google, ou o e-mail.
create or replace function private.gestao_nome_visivel(p_user uuid)
returns text
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(
    nullif(pg_catalog.btrim(pc.nome), ''),
    nullif(pg_catalog.btrim(u.raw_user_meta_data ->> 'full_name'), ''),
    nullif(pg_catalog.btrim(u.raw_user_meta_data ->> 'name'), ''),
    nullif(pg_catalog.lower(pg_catalog.btrim(u.email)), ''),
    'Sem nome'
  )
  from auth.users u
  left join public.painel_contas pc on pc.user_id = u.id
  where u.id = p_user;
$$;

revoke all on function private.gestao_nome_visivel(uuid) from public, anon, authenticated;

create or replace function private.gestao_listar_carros(p_empresa uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  uid uuid;
begin
  uid := private.gestao_exigir_sessao();
  if not private.gestao_sou_gerente(p_empresa) and not exists (
    select 1 from public.gestao_vinculos
    where user_id = uid and empresa_id = p_empresa and status in ('ativo', 'revogado')
  ) then
    raise exception 'nao_autorizado' using errcode = '42501';
  end if;
  return coalesce((
    select jsonb_agg(jsonb_build_object(
      'id', c.id,
      'os', c.os,
      'veiculo', c.veiculo,
      'setor', c.setor,
      'situacao', c.situacao,
      'data_inicio', c.data_inicio,
      'hora_inicio', c.hora_inicio,
      'data_termino', c.data_termino,
      'hora_termino', c.hora_termino,
      'status', c.status,
      'equipe_id', c.equipe_id,
      'origem_id', c.origem_id,
      'atualizado_em', c.atualizado_em,
      'prestador_email', lower(u.email),
      'prestador_nome', private.gestao_nome_visivel(c.prestador_user_id),
      'pausas', coalesce((
        select jsonb_agg(jsonb_build_object(
          'motivo', p.motivo,
          'outro', p.outro,
          'inicio', p.inicio,
          'fim', p.fim
        ) order by p.inicio)
        from public.gestao_pausas p
        where p.carro_id = c.id
      ), '[]'::jsonb)
    ) order by c.atualizado_em desc, c.data_inicio desc, c.os)
    from public.gestao_carros c
    join auth.users u on u.id = c.prestador_user_id
    where c.empresa_id = p_empresa
      and (private.gestao_sou_gerente(p_empresa) or c.prestador_user_id = uid)
  ), '[]'::jsonb);
end;
$$;

create or replace function private.gestao_listar_vinculos(p_empresa uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  uid uuid;
begin
  uid := private.gestao_exigir_sessao();
  if not private.gestao_sou_gerente(p_empresa) then
    raise exception 'nao_gerente' using errcode = '42501';
  end if;
  return coalesce((
    select jsonb_agg(jsonb_build_object(
      'vinculo', v.id,
      'email', lower(u.email),
      'nome', private.gestao_nome_visivel(v.user_id),
      'equipe_id', v.equipe_id,
      'status', v.status,
      'consentimento_em', v.consentimento_em
    ) order by lower(u.email))
    from public.gestao_vinculos v
    join auth.users u on u.id = v.user_id
    where v.empresa_id = p_empresa
  ), '[]'::jsonb);
end;
$$;

create or replace function private.gestao_criar_equipe(p_empresa uuid, p_nome text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  uid uuid;
  novo uuid;
  limpo text;
begin
  uid := private.gestao_exigir_escrita(p_empresa);
  limpo := nullif(pg_catalog.btrim(pg_catalog.regexp_replace(coalesce(p_nome, ''), '\s+', ' ', 'g')), '');
  if limpo is null then
    raise exception 'nome_ausente' using errcode = '23514';
  end if;
  if exists (
    select 1 from public.gestao_equipes
    where empresa_id = p_empresa
      and lower(pg_catalog.btrim(nome)) = lower(limpo)
  ) then
    raise exception 'equipe_repetida' using errcode = '23505';
  end if;
  insert into public.gestao_equipes (empresa_id, nome, criado_por)
  values (p_empresa, limpo, uid)
  returning id into novo;
  perform private.gestao_sla_garantir(p_empresa, uid);
  return jsonb_build_object('ok', true, 'equipe', novo, 'status', 'ativa', 'nome', limpo);
end;
$$;

create or replace function private.gestao_renomear_equipe(p_equipe uuid, p_nome text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  emp uuid;
  limpo text;
begin
  select empresa_id into emp from public.gestao_equipes where id = p_equipe;
  if emp is null then
    raise exception 'equipe_ausente' using errcode = '23514';
  end if;
  perform private.gestao_exigir_escrita(emp);
  limpo := nullif(pg_catalog.btrim(pg_catalog.regexp_replace(coalesce(p_nome, ''), '\s+', ' ', 'g')), '');
  if limpo is null then
    raise exception 'nome_ausente' using errcode = '23514';
  end if;
  if exists (
    select 1 from public.gestao_equipes
    where empresa_id = emp
      and id is distinct from p_equipe
      and lower(pg_catalog.btrim(nome)) = lower(limpo)
  ) then
    raise exception 'equipe_repetida' using errcode = '23505';
  end if;
  update public.gestao_equipes set nome = limpo where id = p_equipe;
  return jsonb_build_object('ok', true, 'equipe', p_equipe, 'nome', limpo);
end;
$$;

create or replace function private.gestao_mover_prestador(p_vinculo uuid, p_equipe uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  linha public.gestao_vinculos%rowtype;
begin
  select * into linha from public.gestao_vinculos where id = p_vinculo;
  if not found then
    raise exception 'vinculo_ausente' using errcode = '23514';
  end if;
  perform private.gestao_exigir_escrita(linha.empresa_id);
  if linha.status = 'revogado' then
    raise exception 'vinculo_indisponivel' using errcode = '23514';
  end if;
  if p_equipe is not null and not exists (
    select 1 from public.gestao_equipes
    where id = p_equipe and empresa_id = linha.empresa_id and status = 'ativa'
  ) then
    raise exception 'equipe_ausente' using errcode = '23514';
  end if;
  update public.gestao_vinculos set equipe_id = p_equipe where id = linha.id;
  return jsonb_build_object('ok', true, 'vinculo', linha.id, 'equipe_id', p_equipe);
end;
$$;

-- Retira só a ficha ativa daquele prestador, depois de ação explícita no aparelho.
-- Revogação continua encerrando o histórico, sem apagar.
create or replace function private.gestao_retirar_carro(p_empresa uuid, p_dispositivo text, p_origem text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  uid uuid;
  carro uuid;
  sit text;
begin
  uid := private.gestao_exigir_sessao();
  if not private.gestao_envio_liberado(p_empresa) then
    raise exception 'envio_bloqueado' using errcode = '42501';
  end if;
  perform private.gestao_aparelho_ativo(p_dispositivo);
  if not exists (
    select 1 from public.gestao_vinculos
    where user_id = uid and empresa_id = p_empresa and status = 'ativo' and consentimento_em is not null
  ) then
    raise exception 'sem_consentimento' using errcode = '42501';
  end if;
  select id, status into carro, sit
  from public.gestao_carros
  where prestador_user_id = uid
    and empresa_id = p_empresa
    and origem_id = pg_catalog.btrim(coalesce(p_origem, ''));
  if not found then
    return jsonb_build_object('ok', true, 'retirou', false, 'motivo', 'ausente');
  end if;
  if sit is distinct from 'ativo' then
    return jsonb_build_object('ok', true, 'retirou', false, 'motivo', 'historico');
  end if;
  delete from public.gestao_pausas where carro_id = carro;
  delete from public.gestao_carros where id = carro and prestador_user_id = uid and status = 'ativo';
  return jsonb_build_object('ok', true, 'retirou', true);
end;
$$;

do $$
declare
  nome_check text;
begin
  select con.conname into nome_check
  from pg_catalog.pg_constraint con
  join pg_catalog.pg_class rel on rel.oid = con.conrelid
  join pg_catalog.pg_namespace nsp on nsp.oid = rel.relnamespace
  where nsp.nspname = 'public'
    and rel.relname = 'painel_empresas'
    and con.contype = 'c'
    and pg_catalog.pg_get_constraintdef(con.oid) ilike '%status%'
    and pg_catalog.pg_get_constraintdef(con.oid) ilike '%revogado%';
  if nome_check is not null then
    execute pg_catalog.format('alter table public.painel_empresas drop constraint %I', nome_check);
  end if;
end $$;

alter table public.painel_empresas drop constraint if exists painel_empresas_status_arquivada;
alter table public.painel_empresas
  add constraint painel_empresas_status_arquivada
  check (status in ('ativo', 'suspenso', 'revogado', 'arquivada'));

alter table public.painel_empresas add column if not exists status_antes_arquivo text;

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

create or replace function private.gestao_sou_gerente(p_empresa uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.painel_empresas e
    where e.id = p_empresa
      and e.gerente_user_id = auth.uid()
      and e.status is distinct from 'arquivada'
  );
$$;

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
    and e.status is distinct from 'arquivada'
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
    return jsonb_build_object(
      'papel', 'prestador',
      'empresa_id', linha.empresa_id,
      'empresa_nome', empresa_nome,
      'vinculo', linha.id,
      'status', linha.status
    );
  end if;
  return jsonb_build_object('papel', 'nenhum');
end;
$$;

create or replace function private.painel_editar_empresa(p_empresa uuid, p_nome text, p_email text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  nome_limpo text := pg_catalog.regexp_replace(pg_catalog.btrim(coalesce(p_nome, '')), '[[:space:]]+', ' ', 'g');
  mail text := lower(pg_catalog.btrim(coalesce(p_email, '')));
  atual public.painel_empresas%rowtype;
  codigo text;
  convite_novo boolean := false;
begin
  perform private.painel_exigir_dono();
  if private.painel_nome_empresa(nome_limpo) = '' or private.painel_nome_empresa(nome_limpo) = 'inova blindagem' then
    raise exception 'empresa_de_teste' using errcode = '23514';
  end if;
  select * into atual
  from public.painel_empresas
  where id = p_empresa and private.painel_nome_empresa(painel_empresas.nome) <> 'inova blindagem';
  if not found then
    raise exception 'empresa_ausente' using errcode = '23514';
  end if;
  update public.painel_empresas
  set nome = nome_limpo
  where id = p_empresa;
  if mail <> '' and mail is distinct from lower(pg_catalog.btrim(coalesce(atual.gerente_email, ''))) then
    if mail !~ '^[^@\s]+@[^@\s]+$' then
      raise exception 'convite_invalido' using errcode = '23514';
    end if;
    codigo := private.painel_codigo();
    insert into public.painel_convites (codigo, email, tipo, empresa_id, criado_por)
    values (codigo, mail, 'gerente', p_empresa, auth.uid());
    convite_novo := true;
  end if;
  return jsonb_build_object(
    'ok', true,
    'empresa', p_empresa,
    'nome', nome_limpo,
    'gerente_email', atual.gerente_email,
    'convite_gestor', convite_novo,
    'acesso_alterado', false
  );
end;
$$;

create or replace function private.painel_arquivar_empresa(p_empresa uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform private.painel_exigir_dono();
  update public.painel_empresas
  set status_antes_arquivo = status,
      status = 'arquivada'
  where id = p_empresa
    and private.painel_nome_empresa(painel_empresas.nome) <> 'inova blindagem'
    and status is distinct from 'arquivada';
  if not found then
    raise exception 'empresa_ausente' using errcode = '23514';
  end if;
  return jsonb_build_object('ok', true, 'status', 'arquivada');
end;
$$;

create or replace function private.painel_restaurar_empresa(p_empresa uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform private.painel_exigir_dono();
  update public.painel_empresas
  set status = case
        when status_antes_arquivo in ('ativo', 'suspenso', 'revogado') then status_antes_arquivo
        else 'ativo'
      end,
      status_antes_arquivo = null
  where id = p_empresa
    and private.painel_nome_empresa(painel_empresas.nome) <> 'inova blindagem'
    and status = 'arquivada';
  if not found then
    raise exception 'empresa_ausente' using errcode = '23514';
  end if;
  return jsonb_build_object(
    'ok', true,
    'status', (select e.status from public.painel_empresas e where e.id = p_empresa)
  );
end;
$$;

create or replace function private.painel_editar_convite(p_convite uuid, p_email text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  mail text := lower(pg_catalog.btrim(coalesce(p_email, '')));
begin
  perform private.painel_exigir_dono();
  if mail !~ '^[^@\s]+@[^@\s]+$' then
    raise exception 'convite_invalido' using errcode = '23514';
  end if;
  update public.painel_convites
  set email = mail
  where id = p_convite and status = 'rascunho';
  if not found then
    raise exception 'convite_ausente' using errcode = '23514';
  end if;
  return jsonb_build_object('ok', true, 'status', 'rascunho');
end;
$$;

create or replace function private.painel_cancelar_convite(p_convite uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform private.painel_exigir_dono();
  update public.painel_convites
  set status = 'cancelado'
  where id = p_convite and status = 'rascunho';
  if not found then
    raise exception 'convite_ausente' using errcode = '23514';
  end if;
  return jsonb_build_object('ok', true, 'status', 'cancelado');
end;
$$;

revoke all on function private.gestao_renomear_equipe(uuid, text) from public, anon;
revoke all on function private.gestao_mover_prestador(uuid, uuid) from public, anon;
revoke all on function private.gestao_retirar_carro(uuid, text, text) from public, anon;
revoke all on function private.painel_editar_empresa(uuid, text, text) from public, anon;
revoke all on function private.painel_editar_convite(uuid, text) from public, anon;
revoke all on function private.painel_cancelar_convite(uuid) from public, anon;
revoke all on function private.painel_arquivar_empresa(uuid) from public, anon;
revoke all on function private.painel_restaurar_empresa(uuid) from public, anon;

grant execute on function private.gestao_renomear_equipe(uuid, text) to authenticated;
grant execute on function private.gestao_mover_prestador(uuid, uuid) to authenticated;
grant execute on function private.gestao_retirar_carro(uuid, text, text) to authenticated;
grant execute on function private.painel_editar_empresa(uuid, text, text) to authenticated;
grant execute on function private.painel_editar_convite(uuid, text) to authenticated;
grant execute on function private.painel_cancelar_convite(uuid) to authenticated;
grant execute on function private.painel_arquivar_empresa(uuid) to authenticated;
grant execute on function private.painel_restaurar_empresa(uuid) to authenticated;

create or replace function public.gestao_renomear_equipe(p_equipe uuid, p_nome text)
returns jsonb language plpgsql security invoker set search_path = ''
as $$ begin return private.gestao_renomear_equipe(p_equipe, p_nome); end; $$;

create or replace function public.gestao_mover_prestador(p_vinculo uuid, p_equipe uuid)
returns jsonb language plpgsql security invoker set search_path = ''
as $$ begin return private.gestao_mover_prestador(p_vinculo, p_equipe); end; $$;

create or replace function public.gestao_retirar_carro(p_empresa uuid, p_dispositivo text, p_origem text)
returns jsonb language plpgsql security invoker set search_path = ''
as $$ begin return private.gestao_retirar_carro(p_empresa, p_dispositivo, p_origem); end; $$;

create or replace function public.painel_editar_empresa(p_empresa uuid, p_nome text, p_email text)
returns jsonb language plpgsql security invoker set search_path = ''
as $$ begin return private.painel_editar_empresa(p_empresa, p_nome, p_email); end; $$;

create or replace function public.painel_editar_convite(p_convite uuid, p_email text)
returns jsonb language plpgsql security invoker set search_path = ''
as $$ begin return private.painel_editar_convite(p_convite, p_email); end; $$;

create or replace function public.painel_cancelar_convite(p_convite uuid)
returns jsonb language plpgsql security invoker set search_path = ''
as $$ begin return private.painel_cancelar_convite(p_convite); end; $$;

create or replace function public.painel_arquivar_empresa(p_empresa uuid)
returns jsonb language plpgsql security invoker set search_path = ''
as $$ begin return private.painel_arquivar_empresa(p_empresa); end; $$;

create or replace function public.painel_restaurar_empresa(p_empresa uuid)
returns jsonb language plpgsql security invoker set search_path = ''
as $$ begin return private.painel_restaurar_empresa(p_empresa); end; $$;

revoke all on function public.gestao_renomear_equipe(uuid, text) from public, anon;
revoke all on function public.gestao_mover_prestador(uuid, uuid) from public, anon;
revoke all on function public.gestao_retirar_carro(uuid, text, text) from public, anon;
revoke all on function public.painel_editar_empresa(uuid, text, text) from public, anon;
revoke all on function public.painel_editar_convite(uuid, text) from public, anon;
revoke all on function public.painel_cancelar_convite(uuid) from public, anon;
revoke all on function public.painel_arquivar_empresa(uuid) from public, anon;
revoke all on function public.painel_restaurar_empresa(uuid) from public, anon;

grant execute on function public.gestao_renomear_equipe(uuid, text) to authenticated;
grant execute on function public.gestao_mover_prestador(uuid, uuid) to authenticated;
grant execute on function public.gestao_retirar_carro(uuid, text, text) to authenticated;
grant execute on function public.painel_editar_empresa(uuid, text, text) to authenticated;
grant execute on function public.painel_editar_convite(uuid, text) to authenticated;
grant execute on function public.painel_cancelar_convite(uuid) to authenticated;
grant execute on function public.painel_arquivar_empresa(uuid) to authenticated;
grant execute on function public.painel_restaurar_empresa(uuid) to authenticated;

notify pgrst, 'reload schema';
