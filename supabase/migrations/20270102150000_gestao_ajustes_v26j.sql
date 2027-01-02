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
  empresa_status text;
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
    select e.nome, e.status into empresa_nome, empresa_status
    from public.painel_empresas e where e.id = linha.empresa_id;
    return jsonb_build_object(
      'papel', 'prestador',
      'empresa_id', linha.empresa_id,
      'empresa_nome', empresa_nome,
      'empresa_status', empresa_status,
      'vinculo', linha.id,
      'status', linha.status
    );
  end if;
  return jsonb_build_object('papel', 'nenhum');
end;
$$;

create or replace function private.painel_encerrar_convites_gestor(p_empresa uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  update public.painel_convites
  set status = 'cancelado'
  where empresa_id = p_empresa
    and tipo = 'gerente'
    and status = 'rascunho';
  update public.painel_pedidos
  set status = 'recusado'
  where empresa_id = p_empresa
    and tipo = 'empresa'
    and status = 'pendente';
end;
$$;

revoke all on function private.painel_encerrar_convites_gestor(uuid) from public, anon, authenticated;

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
  if atual.status = 'arquivada' then
    raise exception 'empresa_arquivada' using errcode = '23514';
  end if;
  update public.painel_empresas
  set nome = nome_limpo
  where id = p_empresa;
  if mail <> '' and mail is distinct from lower(pg_catalog.btrim(coalesce(atual.gerente_email, ''))) then
    if mail !~ '^[^@\s]+@[^@\s]+$' then
      raise exception 'convite_invalido' using errcode = '23514';
    end if;
    perform private.painel_encerrar_convites_gestor(p_empresa);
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
  perform private.painel_encerrar_convites_gestor(p_empresa);
  update public.gestao_convites
  set status = 'cancelado'
  where empresa_id = p_empresa and status = 'rascunho';
  return jsonb_build_object('ok', true, 'status', 'arquivada');
end;
$$;

create or replace function private.painel_restaurar_empresa(p_empresa uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  atual public.painel_empresas%rowtype;
  volta text;
begin
  perform private.painel_exigir_dono();
  select * into atual
  from public.painel_empresas
  where id = p_empresa
    and private.painel_nome_empresa(painel_empresas.nome) <> 'inova blindagem'
    and status = 'arquivada';
  if not found then
    raise exception 'empresa_ausente' using errcode = '23514';
  end if;
  volta := case
    when atual.status_antes_arquivo in ('ativo', 'suspenso', 'revogado') then atual.status_antes_arquivo
    else 'ativo'
  end;
  if volta = 'ativo' and atual.gerente_user_id is not null and exists (
    select 1 from public.painel_empresas e
    where e.gerente_user_id = atual.gerente_user_id
      and e.id is distinct from p_empresa
      and e.status = 'ativo'
  ) then
    raise exception 'gerente_varias_empresas' using errcode = '23514';
  end if;
  update public.painel_empresas
  set status = volta,
      status_antes_arquivo = null
  where id = p_empresa;
  return jsonb_build_object('ok', true, 'status', volta);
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

create or replace function private.painel_resumo()
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  pedidos integer;
  avulsos integer;
  empresas integer;
  vencem integer;
  pessoas_ativas integer;
  carros integer;
begin
  perform private.painel_exigir_dono();
  select count(*) into pedidos from public.painel_pedidos where status = 'pendente';
  select count(*) into avulsos from public.painel_contas where tipo = 'avulso';
  select count(*) into empresas from public.painel_empresas
  where private.painel_nome_empresa(nome) <> 'inova blindagem'
    and status is distinct from 'arquivada';
  select count(*) into vencem from (
    select fim as dia from public.painel_degustacoes
    where status = 'ativa' and fim >= current_date and fim <= current_date + 7
    union all
    select validade from public.painel_licencas
    where status = 'ativa' and validade >= current_date and validade <= current_date + 7
  ) prazos;
  select count(*) into pessoas_ativas
  from auth.users u
  where private.painel_usuario_ativo(u.id);
  select coalesce(sum(
    case
      when pg_catalog.jsonb_typeof(documento -> 'entries') = 'array'
        then pg_catalog.jsonb_array_length(documento -> 'entries')
      else 0
    end
  ), 0)::integer into carros
  from public.copias_conta;
  return jsonb_build_object(
    'pedidos', pedidos,
    'avulsos', avulsos,
    'empresas', empresas,
    'vencem_7_dias', vencem,
    'pessoas_ativas', pessoas_ativas,
    'carros_lancados', carros
  );
end;
$$;

create or replace function private.painel_criar_convite(p_email text, p_tipo text, p_empresa uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  novo text;
  mail text := lower(pg_catalog.btrim(coalesce(p_email, '')));
  sit text;
begin
  perform private.painel_exigir_dono();
  if p_tipo not in ('avulso', 'gerente') or mail !~ '^[^@\s]+@[^@\s]+$' then
    raise exception 'convite_invalido' using errcode = '23514';
  end if;
  if p_tipo = 'gerente' and p_empresa is not null then
    select status into sit from public.painel_empresas where id = p_empresa;
    if sit is null then
      raise exception 'empresa_ausente' using errcode = '23514';
    end if;
    if sit = 'arquivada' then
      raise exception 'empresa_arquivada' using errcode = '23514';
    end if;
    perform private.painel_encerrar_convites_gestor(p_empresa);
  end if;
  novo := private.painel_codigo();
  insert into public.painel_convites (codigo, email, tipo, empresa_id, criado_por)
  values (novo, mail, p_tipo, p_empresa, auth.uid());
  return jsonb_build_object('ok', true, 'codigo', novo, 'status', 'rascunho');
end;
$$;

create or replace function private.painel_aceitar_convite(p_codigo text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  convite public.painel_convites%rowtype;
  mail text := private.painel_email_sessao();
  alvo text := lower(pg_catalog.btrim(coalesce(p_codigo, '')));
  pedido uuid;
  sit text;
begin
  if auth.uid() is null then
    raise exception 'sessao_ausente' using errcode = '42501';
  end if;
  if mail is null then
    raise exception 'sessao_sem_email' using errcode = '42501';
  end if;
  select * into convite
  from public.painel_convites
  where painel_convites.codigo = alvo
  for update;
  if not found or convite.status <> 'rascunho' then
    raise exception 'convite_indisponivel' using errcode = '23514';
  end if;
  if convite.email <> mail then
    raise exception 'email_diferente' using errcode = '42501';
  end if;
  if convite.empresa_id is not null then
    select status into sit from public.painel_empresas where id = convite.empresa_id;
    if sit = 'arquivada' then
      raise exception 'empresa_arquivada' using errcode = '23514';
    end if;
  end if;
  if exists (
    select 1 from public.painel_pedidos
    where user_id = auth.uid() and status = 'pendente'
  ) then
    raise exception 'pedido_pendente' using errcode = '23505';
  end if;
  update public.painel_convites
  set status = 'aceito', aceito_por = auth.uid(), aceito_em = now()
  where id = convite.id;
  insert into public.painel_pedidos (email, nome, tipo, empresa_id, user_id)
  values (mail, mail, case when convite.tipo = 'gerente' then 'empresa' else 'avulso' end, convite.empresa_id, auth.uid())
  returning id into pedido;
  return jsonb_build_object('ok', true, 'pedido', pedido, 'status', 'pendente');
end;
$$;

create or replace function private.painel_decidir_pedido(p_pedido uuid, p_aprovar boolean)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  pedido public.painel_pedidos%rowtype;
  sit text;
begin
  perform private.painel_exigir_dono();
  select * into pedido from public.painel_pedidos where id = p_pedido for update;
  if not found or pedido.status <> 'pendente' then
    raise exception 'pedido_indisponivel' using errcode = '23514';
  end if;
  if p_aprovar is not true then
    update public.painel_pedidos set status = 'recusado', decidido_por = auth.uid() where id = pedido.id;
    return jsonb_build_object('ok', true, 'status', 'recusado');
  end if;
  if pedido.tipo = 'empresa' and pedido.empresa_id is not null then
    select status into sit from public.painel_empresas where id = pedido.empresa_id;
    if sit is null then
      raise exception 'empresa_ausente' using errcode = '23514';
    end if;
    if sit = 'arquivada' then
      raise exception 'empresa_arquivada' using errcode = '23514';
    end if;
    if exists (
      select 1 from public.painel_empresas e
      where e.gerente_user_id = pedido.user_id
        and e.id is distinct from pedido.empresa_id
        and e.status = 'ativo'
    ) then
      raise exception 'gerente_varias_empresas' using errcode = '23514';
    end if;
  end if;
  update public.painel_pedidos set status = 'aprovado', decidido_por = auth.uid() where id = pedido.id;
  insert into public.painel_contas (user_id, email, nome, tipo, empresa_id, status)
  values (
    pedido.user_id,
    pedido.email,
    pedido.nome,
    case when pedido.tipo = 'empresa' then 'gerente' else 'avulso' end,
    pedido.empresa_id,
    'ativo'
  )
  on conflict (user_id) do update
  set status = 'ativo', tipo = excluded.tipo, empresa_id = excluded.empresa_id;
  if pedido.tipo = 'empresa' and pedido.empresa_id is not null then
    update public.painel_empresas
    set gerente_user_id = pedido.user_id, gerente_email = pedido.email
    where id = pedido.empresa_id;
    update public.painel_convites
    set status = 'cancelado'
    where empresa_id = pedido.empresa_id
      and tipo = 'gerente'
      and status = 'rascunho';
    update public.painel_pedidos
    set status = 'recusado', decidido_por = auth.uid()
    where empresa_id = pedido.empresa_id
      and tipo = 'empresa'
      and status = 'pendente'
      and id is distinct from pedido.id;
  end if;
  return jsonb_build_object('ok', true, 'status', 'aprovado');
end;
$$;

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
  select c.* into convite
  from public.painel_convites c
  join public.painel_empresas e on e.id = c.empresa_id
  where c.email = mail
    and c.tipo = 'gerente'
    and c.status = 'rascunho'
    and e.status is distinct from 'arquivada'
  order by c.criado_em desc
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
  select c.* into convite
  from public.gestao_convites c
  join public.painel_empresas e on e.id = c.empresa_id
  where lower(pg_catalog.btrim(c.email)) = email_sessao
    and c.status = 'rascunho'
    and c.expira_em >= now()
    and e.status is distinct from 'arquivada'
  order by c.criado_em desc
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
    'equipe_nome', coalesce(nullif(pg_catalog.btrim(equipe_nome), ''), 'sem equipe')
  );
end;
$$;

create or replace function private.gestao_aceitar_convite(p_codigo text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  uid uuid;
  convite public.gestao_convites%rowtype;
  vinculo uuid;
  aberto public.gestao_vinculos%rowtype;
  sit text;
begin
  uid := private.gestao_exigir_sessao();
  select * into convite from public.gestao_convites where codigo = lower(pg_catalog.btrim(coalesce(p_codigo, '')));
  if not found or convite.status <> 'rascunho' then
    raise exception 'convite_indisponivel' using errcode = '23514';
  end if;
  if convite.expira_em < now() then
    update public.gestao_convites set status = 'expirado' where id = convite.id;
    raise exception 'convite_expirado' using errcode = '23514';
  end if;
  if convite.email is distinct from private.gestao_email() then
    raise exception 'email_divergente' using errcode = '42501';
  end if;
  select e.status into sit from public.painel_empresas e where e.id = convite.empresa_id;
  if sit is distinct from 'ativo' then
    raise exception 'empresa_arquivada' using errcode = '23514';
  end if;
  select * into aberto
  from public.gestao_vinculos
  where user_id = uid and status in ('pendente_consentimento', 'ativo')
  limit 1;
  if found then
    if exists (
      select 1 from public.painel_empresas e
      where e.id = aberto.empresa_id and e.status = 'arquivada'
    ) then
      perform private.gestao_revogar_vinculo(aberto.id);
    else
      raise exception 'vinculo_aberto' using errcode = '23514';
    end if;
  end if;
  update public.gestao_convites
  set status = 'aceito', aceito_por = uid, aceito_em = now()
  where id = convite.id;
  insert into public.gestao_vinculos (empresa_id, user_id, equipe_id, status)
  values (convite.empresa_id, uid, convite.equipe_id, 'pendente_consentimento')
  returning id into vinculo;
  return jsonb_build_object('ok', true, 'vinculo', vinculo, 'status', 'pendente_consentimento');
end;
$$;

create or replace function private.gestao_consentir(p_vinculo uuid, p_texto text, p_confirma boolean)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  uid uuid;
  linha public.gestao_vinculos%rowtype;
  empresa_nome text;
  sit text;
  escopo text;
begin
  uid := private.gestao_exigir_sessao();
  if p_confirma is distinct from true then
    raise exception 'sem_confirmacao' using errcode = '23514';
  end if;
  select * into linha from public.gestao_vinculos where id = p_vinculo and user_id = uid;
  if not found or linha.status <> 'pendente_consentimento' then
    raise exception 'vinculo_indisponivel' using errcode = '23514';
  end if;
  select e.nome, e.status into empresa_nome, sit from public.painel_empresas e where e.id = linha.empresa_id;
  if sit is distinct from 'ativo' then
    raise exception 'empresa_arquivada' using errcode = '23514';
  end if;
  if nullif(pg_catalog.btrim(coalesce(p_texto, '')), '') is null or position(empresa_nome in p_texto) = 0 then
    raise exception 'texto_invalido' using errcode = '23514';
  end if;
  escopo := 'os, veiculo, setor, situacao, datas, horas, pausas';
  update public.gestao_vinculos
  set status = 'ativo',
      consentimento_em = now(),
      consentimento_texto = pg_catalog.btrim(p_texto)
  where id = linha.id;
  insert into public.gestao_consentimentos (vinculo_id, user_id, empresa_id, acao, escopo)
  values (linha.id, uid, linha.empresa_id, 'aceitou', escopo);
  return jsonb_build_object('ok', true, 'status', 'ativo', 'escopo', escopo);
end;
$$;

do $$
declare
  nome_unico text;
begin
  select con.conname into nome_unico
  from pg_catalog.pg_constraint con
  join pg_catalog.pg_class rel on rel.oid = con.conrelid
  join pg_catalog.pg_namespace nsp on nsp.oid = rel.relnamespace
  where nsp.nspname = 'public'
    and rel.relname = 'gestao_carros'
    and con.contype = 'u'
    and pg_catalog.pg_get_constraintdef(con.oid) ilike '%prestador_user_id%'
    and pg_catalog.pg_get_constraintdef(con.oid) ilike '%origem_id%'
    and pg_catalog.pg_get_constraintdef(con.oid) not ilike '%empresa_id%';
  if nome_unico is not null then
    execute pg_catalog.format('alter table public.gestao_carros drop constraint %I', nome_unico);
  end if;
end $$;

alter table public.gestao_carros drop constraint if exists gestao_carros_empresa_prestador_origem;
alter table public.gestao_carros
  add constraint gestao_carros_empresa_prestador_origem
  unique (empresa_id, prestador_user_id, origem_id);

create or replace function private.gestao_enviar_carro(
  p_empresa uuid,
  p_dispositivo text,
  p_origem text,
  p_os text,
  p_veiculo text,
  p_setor text,
  p_situacao text,
  p_data_inicio date,
  p_hora_inicio text,
  p_data_termino date,
  p_hora_termino text,
  p_pausas jsonb
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  uid uuid;
  vinculo public.gestao_vinculos%rowtype;
  carro uuid;
  sit text;
  item jsonb;
  motivo text;
  outro boolean;
  inicio text;
  fim text;
begin
  uid := private.gestao_exigir_sessao();
  if not private.gestao_envio_liberado(p_empresa) then
    raise exception 'envio_bloqueado' using errcode = '42501';
  end if;
  perform private.gestao_aparelho_ativo(p_dispositivo);
  select * into vinculo
  from public.gestao_vinculos
  where user_id = uid and empresa_id = p_empresa and status = 'ativo';
  if not found or vinculo.consentimento_em is null then
    raise exception 'sem_consentimento' using errcode = '42501';
  end if;
  select id, status into carro, sit
  from public.gestao_carros
  where empresa_id = p_empresa
    and prestador_user_id = uid
    and origem_id = pg_catalog.btrim(p_origem);
  if found and sit = 'encerrado' then
    return jsonb_build_object('ok', true, 'carro', carro, 'status', 'encerrado', 'pulou', true);
  end if;
  if found then
    update public.gestao_carros
    set os = pg_catalog.btrim(p_os),
        veiculo = pg_catalog.btrim(p_veiculo),
        setor = pg_catalog.btrim(p_setor),
        situacao = pg_catalog.btrim(p_situacao),
        data_inicio = p_data_inicio,
        hora_inicio = nullif(pg_catalog.btrim(coalesce(p_hora_inicio, '')), ''),
        data_termino = p_data_termino,
        hora_termino = nullif(pg_catalog.btrim(coalesce(p_hora_termino, '')), ''),
        equipe_id = vinculo.equipe_id,
        atualizado_em = now()
    where id = carro
      and empresa_id = p_empresa
      and prestador_user_id = uid;
  else
    insert into public.gestao_carros (
      empresa_id, prestador_user_id, equipe_id, origem_id, os, veiculo, setor, situacao,
      data_inicio, hora_inicio, data_termino, hora_termino, status
    ) values (
      p_empresa, uid, vinculo.equipe_id, pg_catalog.btrim(p_origem), pg_catalog.btrim(p_os), pg_catalog.btrim(p_veiculo),
      pg_catalog.btrim(p_setor), pg_catalog.btrim(p_situacao), p_data_inicio,
      nullif(pg_catalog.btrim(coalesce(p_hora_inicio, '')), ''),
      p_data_termino, nullif(pg_catalog.btrim(coalesce(p_hora_termino, '')), ''), 'ativo'
    ) returning id into carro;
  end if;
  delete from public.gestao_pausas where carro_id = carro;
  if p_pausas is not null and pg_catalog.jsonb_typeof(p_pausas) = 'array' then
    for item in select value from pg_catalog.jsonb_array_elements(p_pausas)
    loop
      motivo := pg_catalog.btrim(coalesce(item ->> 'motivo', ''));
      outro := coalesce((item ->> 'outro')::boolean, false);
      inicio := item ->> 'inicio';
      fim := nullif(item ->> 'fim', '');
      insert into public.gestao_pausas (carro_id, motivo, outro, inicio, fim)
      values (carro, motivo, outro, inicio, fim);
    end loop;
  end if;
  return jsonb_build_object('ok', true, 'carro', carro, 'status', 'ativo');
end;
$$;

create or replace function private.painel_situacao_empresa(p_empresa uuid, p_status text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  atual public.painel_empresas%rowtype;
begin
  perform private.painel_exigir_dono();
  if p_status not in ('ativo', 'suspenso', 'revogado') then
    raise exception 'status_invalido' using errcode = '23514';
  end if;
  select * into atual
  from public.painel_empresas
  where id = p_empresa and private.painel_nome_empresa(nome) <> 'inova blindagem';
  if not found then
    raise exception 'empresa_ausente' using errcode = '23514';
  end if;
  if atual.status = 'arquivada' then
    raise exception 'empresa_arquivada' using errcode = '23514';
  end if;
  if p_status = 'ativo' and atual.gerente_user_id is not null and exists (
    select 1 from public.painel_empresas e
    where e.gerente_user_id = atual.gerente_user_id
      and e.id is distinct from p_empresa
      and e.status = 'ativo'
  ) then
    raise exception 'gerente_varias_empresas' using errcode = '23514';
  end if;
  update public.painel_empresas set status = p_status
  where id = p_empresa;
  return jsonb_build_object('ok', true, 'status', p_status);
end;
$$;

revoke all on function private.gestao_enviar_carro(uuid, text, text, text, text, text, text, date, text, date, text, jsonb) from public, anon;
revoke all on function private.painel_situacao_empresa(uuid, text) from public, anon;
grant execute on function private.gestao_enviar_carro(uuid, text, text, text, text, text, text, date, text, date, text, jsonb) to authenticated;
grant execute on function private.painel_situacao_empresa(uuid, text) to authenticated;

revoke all on function private.painel_resumo() from public, anon;
revoke all on function private.painel_criar_convite(text, text, uuid) from public, anon;
revoke all on function private.painel_aceitar_convite(text) from public, anon;
revoke all on function private.painel_decidir_pedido(uuid, boolean) from public, anon;
revoke all on function private.painel_meu_convite_gestor() from public, anon;
revoke all on function private.gestao_meu_convite() from public, anon;
revoke all on function private.gestao_aceitar_convite(text) from public, anon;
revoke all on function private.gestao_consentir(uuid, text, boolean) from public, anon;

grant execute on function private.painel_resumo() to authenticated;
grant execute on function private.painel_criar_convite(text, text, uuid) to authenticated;
grant execute on function private.painel_aceitar_convite(text) to authenticated;
grant execute on function private.painel_decidir_pedido(uuid, boolean) to authenticated;
grant execute on function private.painel_meu_convite_gestor() to authenticated;
grant execute on function private.gestao_meu_convite() to authenticated;
grant execute on function private.gestao_aceitar_convite(text) to authenticated;
grant execute on function private.gestao_consentir(uuid, text, boolean) to authenticated;

notify pgrst, 'reload schema';
