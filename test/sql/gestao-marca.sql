-- Marca pública por slug. Anon não lê tabela nem dado privado.

update public.painel_empresas
set slug = 'oficina-norte-gestao',
    logo_path = 'oficina-norte-gestao/logo.png',
    cor = '#1d4e89'
where id = 'a2000000-0000-4000-8000-000000000001';

insert into public.painel_empresas (nome, slug, logo_path, cor, status)
values ('Oficina Marca', 'oficina-marca', 'oficina-marca/logo.png', '#1d4e89', 'ativo')
on conflict (slug) do update
  set logo_path = excluded.logo_path, cor = excluded.cor, status = 'ativo';

do $$
declare
  marca jsonb;
  definer boolean;
begin
  select p.prosecdef into definer
  from pg_catalog.pg_proc p
  join pg_catalog.pg_namespace n on n.oid = p.pronamespace
  where n.nspname = 'public' and p.proname = 'gestao_marca_por_slug';
  if definer then raise exception 'leitura publica ficou security definer antes do reforco'; end if;
  if has_table_privilege('anon', 'public.painel_empresas', 'select') then
    raise exception 'anon leu painel_empresas';
  end if;
  if has_function_privilege('anon', 'public.painel_gravar_marca(uuid,text,text)', 'execute') then
    raise exception 'anon gravou marca';
  end if;
  if has_function_privilege('anon', 'public.painel_listar_empresas()', 'execute') then
    raise exception 'anon listou empresas';
  end if;
  if has_function_privilege('anon', 'public.gestao_minha_marca()', 'execute') then
    raise exception 'anon leu marca da sessao';
  end if;
end $$;

set role anon;
do $$
declare marca jsonb;
begin
  marca := public.gestao_marca_por_slug('oficina-marca');
  if marca is null then raise exception 'marca publica ausente'; end if;
  if marca ? 'id' or marca ? 'gerente_email' or marca ? 'slug' or marca ? 'logo_path' then
    raise exception 'marca publica vazou campo privado';
  end if;
  if marca->>'nome' is distinct from 'Oficina Marca' then raise exception 'nome publico errado'; end if;
  if marca->>'cor' is distinct from '#1d4e89' then raise exception 'cor publica errada'; end if;
  if marca->>'logo_url' is distinct from 'gestao-logos/oficina-marca/logo.png' then
    raise exception 'logo publico errado';
  end if;
  if public.gestao_marca_por_slug('empresa-que-nao-existe') is not null then
    raise exception 'slug inexistente devolveu marca';
  end if;
  begin
    perform count(*) from public.painel_empresas;
    raise exception 'anon selecionou empresas';
  exception
    when insufficient_privilege then null;
  end;
end $$;
reset role;

set role authenticated;
select set_config('request.jwt.claim.sub', '11111111-1111-4111-8111-111111111111', false);
do $$
begin
  begin
    perform public.painel_gravar_marca(
      (select id from public.painel_empresas where slug = 'oficina-marca'),
      'oficina-marca/logo.png',
      '#1d4e89'
    );
    raise exception 'nao dono gravou marca';
  exception
    when insufficient_privilege then null;
    when others then
      if sqlerrm not like '%nao_proprietario%' and sqlerrm not like '%permission denied%' then
        raise;
      end if;
  end;
end $$;
reset role;
