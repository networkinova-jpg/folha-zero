-- Arquivo para revisão. Aditivo. Não aplicar por este agente.
-- A recuperação só marca conta criada por este fluxo de código.
-- A Edge Function grava folha_codigo_acesso em app_metadata, que o cliente não altera.
-- Conta criada de outro jeito, mesmo sem nunca ter entrado, continua pedindo Google.

create or replace function private.gestao_conta_codigo_recuperavel(p_user uuid, p_email text)
returns boolean
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  email_limpo text;
  tem_identidade boolean := false;
  marca_fluxo text;
begin
  email_limpo := private.gestao_email_limpo(p_email);
  if p_user is null or email_limpo = '' then
    return false;
  end if;
  if exists (select 1 from private.painel_donos d where d.user_id = p_user and d.ativo) then
    return false;
  end if;
  if exists (select 1 from private.gestao_contas_codigo c where c.user_id = p_user) then
    return false;
  end if;
  if not exists (
    select 1 from information_schema.columns
    where table_schema = 'auth'
      and table_name = 'users'
      and column_name = 'raw_app_meta_data'
  ) then
    return false;
  end if;
  execute
    'select u.raw_app_meta_data ->> ''folha_codigo_acesso''
     from auth.users u
     where u.id = $1
       and lower(pg_catalog.btrim(u.email)) = $2
       and u.deleted_at is null
       and u.last_sign_in_at is null'
    into marca_fluxo
    using p_user, email_limpo;
  if marca_fluxo is distinct from 'true' then
    return false;
  end if;
  if exists (
    select 1 from public.painel_empresas e
    where e.gerente_user_id = p_user
  ) then
    return false;
  end if;
  if exists (
    select 1 from public.gestao_vinculos v
    where v.user_id = p_user
  ) then
    return false;
  end if;
  if exists (
    select 1 from information_schema.tables
    where table_schema = 'auth' and table_name = 'identities'
  ) then
    execute
      'select exists (
         select 1 from auth.identities i
         where i.user_id = $1
           and i.provider is distinct from ''email''
       )'
      into tem_identidade
      using p_user;
    if tem_identidade then
      return false;
    end if;
  end if;
  return true;
end;
$$;

revoke all on function private.gestao_conta_codigo_recuperavel(uuid, text) from public, anon, authenticated;
