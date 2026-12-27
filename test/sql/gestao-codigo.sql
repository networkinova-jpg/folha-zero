-- Código de acesso: hash, validade, uso único, bloqueio e e-mail errado.

insert into public.painel_convites (codigo, email, tipo, status, criado_por)
values ('codacesso1', 'gestor.codigo@example.invalid', 'gerente', 'rascunho', '66666666-6666-4666-8666-666666666666');

do $$
declare
  convite uuid;
  gerado jsonb;
  hash_salvo text;
  consumo jsonb;
  i int;
begin
  select id into convite from public.painel_convites where codigo = 'codacesso1';
  perform set_config('request.jwt.claim.sub', '66666666-6666-4666-8666-666666666666', true);
  gerado := public.painel_gerar_codigo_acesso(convite);
  if gerado->>'codigo' !~ '^[0-9]{6}$' then raise exception 'codigo nao tem 6 digitos'; end if;
  select codigo_hash into hash_salvo from private.gestao_codigos_acesso where convite_id = convite and usado_em is null;
  if hash_salvo is null or hash_salvo = gerado->>'codigo' then raise exception 'codigo ficou em claro'; end if;
  if hash_salvo is distinct from private.gestao_hash_codigo('gestor.codigo@example.invalid', gerado->>'codigo') then
    raise exception 'hash divergente';
  end if;

  consumo := private.gestao_consumir_codigo('outra.pessoa@example.invalid', gerado->>'codigo');
  if consumo->>'ok' is distinct from 'false' then raise exception 'email errado entrou'; end if;

  consumo := private.gestao_consumir_codigo('gestor.codigo@example.invalid', gerado->>'codigo');
  if consumo->>'ok' is distinct from 'true' then raise exception 'codigo valido recusado'; end if;
  consumo := private.gestao_consumir_codigo('gestor.codigo@example.invalid', gerado->>'codigo');
  if consumo->>'motivo' is distinct from 'usado' then raise exception 'codigo reutilizado'; end if;

  gerado := public.painel_gerar_codigo_acesso(convite);
  update private.gestao_codigos_acesso set expira_em = now() - interval '1 minute' where convite_id = convite and usado_em is null;
  consumo := private.gestao_consumir_codigo('gestor.codigo@example.invalid', gerado->>'codigo');
  if consumo->>'motivo' is distinct from 'expirado' then raise exception 'codigo vencido entrou'; end if;

  gerado := public.painel_gerar_codigo_acesso(convite);
  for i in 1..5 loop
    consumo := private.gestao_consumir_codigo('gestor.codigo@example.invalid', '000000');
  end loop;
  if consumo->>'motivo' is distinct from 'bloqueado' then raise exception 'sem bloqueio apos tentativas'; end if;
  consumo := private.gestao_consumir_codigo('gestor.codigo@example.invalid', gerado->>'codigo');
  if consumo->>'motivo' is distinct from 'bloqueado' then raise exception 'bloqueio nao segurou o codigo certo'; end if;
end $$;

do $$
begin
  if has_table_privilege('anon', 'private.gestao_codigos_acesso', 'select')
     or has_function_privilege('anon', 'public.painel_gerar_codigo_acesso(uuid)', 'execute')
     or has_function_privilege('authenticated', 'private.gestao_consumir_codigo(text,text)', 'execute') then
    raise exception 'grant folgado no codigo de acesso';
  end if;
end $$;
