-- Código de acesso: HMAC, reserva, conta existente, empresa, papel e limite por e-mail.

insert into public.painel_empresas (id, nome, slug, gerente_email, status)
values ('b2000000-0000-4000-8000-000000000002', 'Vidro Sul Gestao', 'vidro-sul-gestao', 'sul.gerente@example.invalid', 'ativo')
on conflict (id) do nothing;

insert into auth.users (id, email, email_confirmed_at, last_sign_in_at)
values
  ('c1000000-0000-4000-8000-000000000001', 'conta.existente@example.invalid', now(), now()),
  ('c1000000-0000-4000-8000-000000000002', 'codigo.novo@example.invalid', now(), null)
on conflict (id) do update set email = excluded.email, email_confirmed_at = excluded.email_confirmed_at, last_sign_in_at = excluded.last_sign_in_at;

insert into public.gestao_convites (codigo, email, empresa_id, status, criado_por)
values
  ('convexist1', 'conta.existente@example.invalid', 'a2000000-0000-4000-8000-000000000001', 'rascunho', 'a1000000-0000-4000-8000-000000000001'),
  ('convnovo01', 'codigo.novo@example.invalid', 'a2000000-0000-4000-8000-000000000001', 'rascunho', 'a1000000-0000-4000-8000-000000000001')
on conflict (codigo) do nothing;

select private.gestao_marcar_conta_codigo('c1000000-0000-4000-8000-000000000002', 'codigo.novo@example.invalid');

do $$
declare
  gerado jsonb;
  hash_salvo text;
  sal_salvo text;
  reserva jsonb;
  confirma jsonb;
  i int;
  empresa uuid := 'a2000000-0000-4000-8000-000000000001';
  outra uuid := 'b2000000-0000-4000-8000-000000000002';
begin
  perform set_config('request.jwt.claim.sub', 'a1000000-0000-4000-8000-000000000001', true);
  set role authenticated;
  begin
    perform public.gestao_gerar_codigo_acesso(empresa, 'conta.existente@example.invalid');
    raise exception 'codigo gerado para conta existente';
  exception
    when insufficient_privilege then null;
    when others then
      if sqlerrm not like '%use_google%' and sqlerrm not like '%permission denied%' then
        raise;
      end if;
  end;
  gerado := public.gestao_gerar_codigo_acesso(empresa, 'codigo.novo@example.invalid');
  reset role;
  if gerado->>'codigo' !~ '^[0-9]{6}$' then raise exception 'codigo nao tem 6 digitos'; end if;
  if gerado->>'papel' is distinct from 'equipe' then raise exception 'papel do prestador errado'; end if;
  select codigo_hash, codigo_sal into hash_salvo, sal_salvo
  from private.gestao_codigos_acesso
  where empresa_id = empresa and email = 'codigo.novo@example.invalid' and usado_em is null and revogado_em is null;
  if hash_salvo is null or hash_salvo = gerado->>'codigo' then raise exception 'codigo ficou em claro'; end if;
  if hash_salvo is distinct from private.gestao_hash_codigo(sal_salvo, 'codigo.novo@example.invalid', gerado->>'codigo') then
    raise exception 'hmac divergente';
  end if;
  if hash_salvo = encode(sha256(convert_to(sal_salvo || ':codigo.novo@example.invalid:' || (gerado->>'codigo'), 'UTF8')), 'hex') then
    raise exception 'hash ainda e sha256 sem segredo';
  end if;

  reserva := private.gestao_reservar_codigo('outra.pessoa@example.invalid', gerado->>'codigo', 'oficina-norte-gestao');
  if reserva->>'ok' is distinct from 'false' then raise exception 'email errado entrou'; end if;

  reserva := private.gestao_reservar_codigo('codigo.novo@example.invalid', gerado->>'codigo', 'vidro-sul-gestao');
  if reserva->>'ok' is distinct from 'false' then raise exception 'codigo de outra empresa entrou'; end if;

  reserva := private.gestao_reservar_codigo('codigo.novo@example.invalid', gerado->>'codigo', 'oficina-norte-gestao');
  if reserva->>'ok' is distinct from 'true' then raise exception 'codigo valido recusado'; end if;
  if reserva->>'criar_conta' is distinct from 'false' then raise exception 'conta de codigo nao foi reconhecida'; end if;

  -- generateLink falhou: libera e o codigo continua valendo
  perform private.gestao_liberar_codigo((reserva->>'reserva')::uuid);
  reserva := private.gestao_reservar_codigo('codigo.novo@example.invalid', gerado->>'codigo', 'oficina-norte-gestao');
  if reserva->>'ok' is distinct from 'true' then raise exception 'codigo perdido depois da falha'; end if;
  confirma := private.gestao_confirmar_codigo((reserva->>'reserva')::uuid);
  if confirma->>'ok' is distinct from 'true' then raise exception 'confirmacao falhou'; end if;
  reserva := private.gestao_reservar_codigo('codigo.novo@example.invalid', gerado->>'codigo', 'oficina-norte-gestao');
  if reserva->>'ok' is distinct from 'false' then raise exception 'codigo reutilizado'; end if;

  update public.painel_empresas
  set gerente_user_id = 'c1000000-0000-4000-8000-000000000002'
  where id = outra;
  perform set_config('request.jwt.claim.sub', 'a1000000-0000-4000-8000-000000000001', true);
  set role authenticated;
  begin
    perform public.gestao_gerar_codigo_acesso(empresa, 'codigo.novo@example.invalid');
    raise exception 'codigo gerado depois de subir privilegio';
  exception
    when others then
      if sqlerrm like '%codigo gerado depois%' then raise; end if;
  end;
  reset role;

  perform set_config('request.jwt.claim.sub', '66666666-6666-4666-8666-666666666666', true);
  set role authenticated;
  begin
    perform public.painel_gerar_codigo_acesso(empresa, 'gestao.gerente@example.invalid');
    raise exception 'dono gerou codigo para gestor existente';
  exception
    when others then
      if sqlerrm like '%dono gerou codigo%' then raise; end if;
  end;
  reset role;

  insert into auth.users (id, email, email_confirmed_at)
  values ('c1000000-0000-4000-8000-000000000003', 'codigo.dois@example.invalid', now())
  on conflict (id) do nothing;
  insert into public.gestao_convites (codigo, email, empresa_id, status, criado_por)
  values ('convdois01', 'codigo.dois@example.invalid', empresa, 'rascunho', 'a1000000-0000-4000-8000-000000000001')
  on conflict (codigo) do nothing;
  perform private.gestao_marcar_conta_codigo('c1000000-0000-4000-8000-000000000003', 'codigo.dois@example.invalid');

  perform set_config('request.jwt.claim.sub', 'a1000000-0000-4000-8000-000000000001', true);
  set role authenticated;
  gerado := public.gestao_gerar_codigo_acesso(empresa, 'codigo.dois@example.invalid');
  reset role;
  update private.gestao_codigos_acesso
  set expira_em = now() - interval '1 minute'
  where empresa_id = empresa and email = 'codigo.dois@example.invalid' and usado_em is null and revogado_em is null;
  reserva := private.gestao_reservar_codigo('codigo.dois@example.invalid', gerado->>'codigo', 'oficina-norte-gestao');
  if reserva->>'ok' is distinct from 'false' then raise exception 'codigo vencido entrou'; end if;

  perform set_config('request.jwt.claim.sub', 'a1000000-0000-4000-8000-000000000001', true);
  set role authenticated;
  gerado := public.gestao_gerar_codigo_acesso(empresa, 'codigo.dois@example.invalid');
  perform public.gestao_revogar_codigo_acesso(empresa, 'codigo.dois@example.invalid');
  reset role;
  reserva := private.gestao_reservar_codigo('codigo.dois@example.invalid', gerado->>'codigo', 'oficina-norte-gestao');
  if reserva->>'ok' is distinct from 'false' then raise exception 'codigo revogado entrou'; end if;

  perform set_config('request.jwt.claim.sub', 'a1000000-0000-4000-8000-000000000001', true);
  set role authenticated;
  gerado := public.gestao_gerar_codigo_acesso(empresa, 'codigo.dois@example.invalid');
  begin
    perform public.gestao_gerar_codigo_acesso(outra, 'sul.gerente@example.invalid');
    raise exception 'gestor gerou codigo de outra empresa';
  exception
    when others then
      if sqlerrm like '%gestor gerou codigo de outra%' then raise; end if;
  end;
  reset role;

  for i in 1..5 loop
    reserva := private.gestao_reservar_codigo('codigo.dois@example.invalid', '000000', 'oficina-norte-gestao');
  end loop;
  if reserva->>'motivo' is distinct from 'bloqueado' then raise exception 'sem bloqueio apos tentativas'; end if;
  reserva := private.gestao_reservar_codigo('codigo.dois@example.invalid', gerado->>'codigo', 'oficina-norte-gestao');
  if reserva->>'motivo' is distinct from 'bloqueado' then raise exception 'bloqueio nao segurou o codigo certo'; end if;

  -- o bloqueio de um e-mail nao derruba outro
  insert into auth.users (id, email, email_confirmed_at)
  values ('c1000000-0000-4000-8000-000000000004', 'codigo.tres@example.invalid', now())
  on conflict (id) do nothing;
  insert into public.gestao_convites (codigo, email, empresa_id, status, criado_por)
  values ('convtres01', 'codigo.tres@example.invalid', empresa, 'rascunho', 'a1000000-0000-4000-8000-000000000001')
  on conflict (codigo) do nothing;
  perform private.gestao_marcar_conta_codigo('c1000000-0000-4000-8000-000000000004', 'codigo.tres@example.invalid');
  perform set_config('request.jwt.claim.sub', 'a1000000-0000-4000-8000-000000000001', true);
  set role authenticated;
  gerado := public.gestao_gerar_codigo_acesso(empresa, 'codigo.tres@example.invalid');
  reset role;
  reserva := private.gestao_reservar_codigo('codigo.tres@example.invalid', gerado->>'codigo', 'oficina-norte-gestao');
  if reserva->>'ok' is distinct from 'true' then raise exception 'bloqueio de um email travou outro'; end if;
  perform private.gestao_liberar_codigo((reserva->>'reserva')::uuid);

  update public.painel_empresas set status = 'arquivada' where id = empresa;
  reserva := private.gestao_reservar_codigo('codigo.tres@example.invalid', gerado->>'codigo', 'oficina-norte-gestao');
  if reserva->>'ok' is distinct from 'false' then raise exception 'empresa arquivada aceitou codigo'; end if;
  update public.painel_empresas set status = 'ativo' where id = empresa;
end $$;

do $$
declare
  definer boolean;
begin
  if has_table_privilege('anon', 'private.gestao_codigos_acesso', 'select')
     or has_function_privilege('anon', 'public.painel_gerar_codigo_acesso(uuid,text)', 'execute')
     or has_function_privilege('authenticated', 'public.gestao_reservar_codigo(text,text,text)', 'execute')
     or has_function_privilege('anon', 'public.gestao_reservar_codigo(text,text,text)', 'execute')
     or has_function_privilege('service_role', 'public.gestao_consumir_codigo(text,text,text)', 'execute') then
    raise exception 'grant folgado no codigo de acesso';
  end if;
  if has_schema_privilege('anon', 'private', 'usage') then
    raise exception 'anon ganhou usage no schema private';
  end if;
  select p.prosecdef into definer
  from pg_catalog.pg_proc p
  join pg_catalog.pg_namespace n on n.oid = p.pronamespace
  where n.nspname = 'public' and p.proname = 'gestao_marca_por_slug';
  if definer is distinct from true then
    raise exception 'marca publica precisa da excecao documentada';
  end if;
end $$;

set role anon;
do $$
declare marca jsonb;
begin
  marca := public.gestao_marca_por_slug('oficina-norte-gestao');
  if marca is null then raise exception 'marca publica ausente depois do reforco'; end if;
  if marca ? 'id' or marca ? 'gerente_email' then raise exception 'marca publica vazou campo privado'; end if;
end $$;
reset role;

set role authenticated;
select set_config('request.jwt.claim.sub', '66666666-6666-4666-8666-666666666666', false);
do $$
begin
  begin
    perform public.painel_gravar_marca(
      'a2000000-0000-4000-8000-000000000001',
      '../segredo/logo.png',
      '#1d4e89'
    );
    raise exception 'logo com ponto ponto aceito';
  exception
    when others then
      if sqlerrm like '%logo com ponto%' then raise; end if;
  end;
  perform public.painel_gravar_marca('a2000000-0000-4000-8000-000000000001', '', '');
end $$;
reset role;
do $$
begin
  if exists (
    select 1 from public.painel_empresas
    where id = 'a2000000-0000-4000-8000-000000000001'
      and (logo_path is not null or cor is not null)
  ) then
    raise exception 'nao removeu logo nem voltou a cor';
  end if;
end $$;
