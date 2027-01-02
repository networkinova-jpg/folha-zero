-- Código de acesso: hash, validade, uso único, bloqueio, empresa e papel.

insert into public.painel_empresas (id, nome, slug, gerente_email, status)
values ('b2000000-0000-4000-8000-000000000002', 'Vidro Sul Gestao', 'vidro-sul-gestao', 'sul.gerente@example.invalid', 'ativo')
on conflict (id) do nothing;

insert into public.painel_convites (codigo, email, tipo, empresa_id, status, criado_por)
values ('codgestor1', 'gestao.gerente@example.invalid', 'gerente', 'a2000000-0000-4000-8000-000000000001', 'aceito', '66666666-6666-4666-8666-666666666666')
on conflict (codigo) do nothing;

do $$
declare
  gerado jsonb;
  hash_salvo text;
  sal_salvo text;
  consumo jsonb;
  i int;
  empresa uuid := 'a2000000-0000-4000-8000-000000000001';
  outra uuid := 'b2000000-0000-4000-8000-000000000002';
begin
  perform set_config('request.jwt.claim.sub', '66666666-6666-4666-8666-666666666666', true);
  set role authenticated;
  gerado := public.painel_gerar_codigo_acesso(empresa, 'gestao.gerente@example.invalid');
  reset role;
  if gerado->>'codigo' !~ '^[0-9]{6}$' then raise exception 'codigo nao tem 6 digitos'; end if;
  if gerado->>'papel' is distinct from 'gerente' then raise exception 'papel do gestor errado'; end if;
  select codigo_hash, codigo_sal into hash_salvo, sal_salvo
  from private.gestao_codigos_acesso
  where empresa_id = empresa and email = 'gestao.gerente@example.invalid' and usado_em is null and revogado_em is null;
  if hash_salvo is null or hash_salvo = gerado->>'codigo' then raise exception 'codigo ficou em claro'; end if;
  if hash_salvo is distinct from private.gestao_hash_codigo(sal_salvo, 'gestao.gerente@example.invalid', gerado->>'codigo') then
    raise exception 'hash divergente';
  end if;

  consumo := private.gestao_consumir_codigo('outra.pessoa@example.invalid', gerado->>'codigo', 'oficina-norte-gestao');
  if consumo->>'ok' is distinct from 'false' then raise exception 'email errado entrou'; end if;

  consumo := private.gestao_consumir_codigo('gestao.gerente@example.invalid', gerado->>'codigo', 'vidro-sul-gestao');
  if consumo->>'ok' is distinct from 'false' then raise exception 'codigo de outra empresa entrou'; end if;

  consumo := private.gestao_consumir_codigo('gestao.gerente@example.invalid', gerado->>'codigo', 'oficina-norte-gestao');
  if consumo->>'ok' is distinct from 'true' then raise exception 'codigo valido recusado'; end if;
  consumo := private.gestao_consumir_codigo('gestao.gerente@example.invalid', gerado->>'codigo', 'oficina-norte-gestao');
  if consumo->>'ok' is distinct from 'false' then raise exception 'codigo reutilizado'; end if;

  perform set_config('request.jwt.claim.sub', '66666666-6666-4666-8666-666666666666', true);
  set role authenticated;
  gerado := public.painel_gerar_codigo_acesso(empresa, 'gestao.gerente@example.invalid');
  reset role;
  update private.gestao_codigos_acesso
  set expira_em = now() - interval '1 minute'
  where empresa_id = empresa and email = 'gestao.gerente@example.invalid' and usado_em is null and revogado_em is null;
  consumo := private.gestao_consumir_codigo('gestao.gerente@example.invalid', gerado->>'codigo', 'oficina-norte-gestao');
  if consumo->>'ok' is distinct from 'false' then raise exception 'codigo vencido entrou'; end if;

  perform set_config('request.jwt.claim.sub', '66666666-6666-4666-8666-666666666666', true);
  set role authenticated;
  gerado := public.painel_gerar_codigo_acesso(empresa, 'gestao.gerente@example.invalid');
  perform public.painel_revogar_codigo_acesso(empresa, 'gestao.gerente@example.invalid');
  reset role;
  consumo := private.gestao_consumir_codigo('gestao.gerente@example.invalid', gerado->>'codigo', 'oficina-norte-gestao');
  if consumo->>'ok' is distinct from 'false' then raise exception 'codigo revogado entrou'; end if;

  perform set_config('request.jwt.claim.sub', 'a1000000-0000-4000-8000-000000000001', true);
  set role authenticated;
  gerado := public.gestao_gerar_codigo_acesso(empresa, 'gestao.prestador@example.invalid');
  reset role;
  if gerado->>'papel' is distinct from 'equipe' then raise exception 'papel do prestador errado'; end if;
  consumo := private.gestao_consumir_codigo('gestao.prestador@example.invalid', gerado->>'codigo', 'oficina-norte-gestao');
  if consumo->>'ok' is distinct from 'true' then raise exception 'codigo do prestador recusado'; end if;

  perform set_config('request.jwt.claim.sub', 'a1000000-0000-4000-8000-000000000001', true);
  set role authenticated;
  begin
    perform public.gestao_gerar_codigo_acesso(outra, 'sul.gerente@example.invalid');
    raise exception 'gestor gerou codigo de outra empresa';
  exception
    when insufficient_privilege then null;
    when others then
      if sqlerrm not like '%nao_gerente%' and sqlerrm not like '%permission denied%' then
        raise;
      end if;
  end;
  reset role;

  perform set_config('request.jwt.claim.sub', '11111111-1111-4111-8111-111111111111', true);
  set role authenticated;
  begin
    perform public.painel_gerar_codigo_acesso(empresa, 'gestao.gerente@example.invalid');
    raise exception 'nao dono gerou codigo no painel';
  exception
    when insufficient_privilege then null;
    when others then
      if sqlerrm not like '%nao_proprietario%' and sqlerrm not like '%permission denied%' then
        raise;
      end if;
  end;
  reset role;

  perform set_config('request.jwt.claim.sub', '66666666-6666-4666-8666-666666666666', true);
  set role authenticated;
  gerado := public.painel_gerar_codigo_acesso(empresa, 'gestao.gerente@example.invalid');
  reset role;
  for i in 1..5 loop
    consumo := private.gestao_consumir_codigo('gestao.gerente@example.invalid', '000000', 'oficina-norte-gestao');
  end loop;
  if consumo->>'motivo' is distinct from 'bloqueado' then raise exception 'sem bloqueio apos tentativas'; end if;
  consumo := private.gestao_consumir_codigo('gestao.gerente@example.invalid', gerado->>'codigo', 'oficina-norte-gestao');
  if consumo->>'motivo' is distinct from 'bloqueado' then raise exception 'bloqueio nao segurou o codigo certo'; end if;
end $$;

do $$
begin
  if has_table_privilege('anon', 'private.gestao_codigos_acesso', 'select')
     or has_function_privilege('anon', 'public.painel_gerar_codigo_acesso(uuid,text)', 'execute')
     or has_function_privilege('authenticated', 'public.gestao_consumir_codigo(text,text,text)', 'execute')
     or has_function_privilege('authenticated', 'private.gestao_consumir_codigo(text,text,text)', 'execute')
     or has_function_privilege('anon', 'public.gestao_consumir_codigo(text,text,text)', 'execute') then
    raise exception 'grant folgado no codigo de acesso';
  end if;
end $$;
