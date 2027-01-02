// Função de borda preparada. Não publicar por este agente.
// A chave de serviço fica só no ambiente do servidor. O cliente nunca a recebe.
// Reserva o código, cria sessão só para conta deste fluxo e confirma o uso depois.
// Conta já existente não recebe sessão por código. A busca da conta não usa lista paginada.
// Se a conta nasceu neste fluxo e a marca falhou, a próxima entrada marca de novo
// só quando app_metadata.folha_codigo_acesso ficou gravado, a conta nunca entrou
// e não tem outro papel. Conta criada de outro jeito não é recuperada.
// Não envia e-mail e não usa SMTP. generateLink fica só no servidor.

import { createClient } from 'https://esm.sh/@supabase/supabase-js@2.119.0';

const cors = {
  'access-control-allow-origin': '*',
  'access-control-allow-headers': 'authorization, apikey, content-type',
  'content-type': 'application/json; charset=utf-8'
};

function resposta(status: number, corpo: Record<string, unknown>) {
  return new Response(JSON.stringify(corpo), { status, headers: cors });
}

function emailLimpo(valor: unknown) {
  return String(valor || '').trim().toLowerCase();
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors });
  if (req.method !== 'POST') return resposta(405, { ok: false, motivo: 'metodo' });

  const url = Deno.env.get('SUPABASE_URL') || '';
  const servico = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') || '';
  if (!url || !servico) return resposta(503, { ok: false, motivo: 'projeto_nao_configurado' });

  let corpo: { email?: string; codigo?: string; slug?: string } = {};
  try { corpo = await req.json(); } catch (_) { return resposta(400, { ok: false, motivo: 'invalido' }); }
  const email = emailLimpo(corpo.email);
  const codigo = String(corpo.codigo || '').replace(/\D/g, '');
  const slug = String(corpo.slug || '').trim().toLowerCase();
  if (!email || codigo.length !== 6) return resposta(400, { ok: false, motivo: 'invalido' });

  const admin = createClient(url, servico, { auth: { persistSession: false, autoRefreshToken: false } });
  const reservado = await admin.rpc('gestao_reservar_codigo', { p_email: email, p_codigo: codigo, p_slug: slug });
  if (reservado.error || !reservado.data || reservado.data.ok !== true) {
    const motivo = reservado.data && reservado.data.motivo === 'bloqueado'
      ? 'bloqueado'
      : reservado.data && reservado.data.motivo === 'use_google'
        ? 'use_google'
        : 'invalido';
    return resposta(401, { ok: false, motivo });
  }

  const reserva = reservado.data.reserva;
  const liberar = async () => {
    if (reserva) await admin.rpc('gestao_liberar_codigo', { p_reserva: reserva });
  };

  try {
    if (reservado.data.criar_conta === true || reservado.data.marcar_conta === true) {
      if (reservado.data.criar_conta === true) {
        const criado = await admin.auth.admin.createUser({
          email,
          email_confirm: true,
          app_metadata: { folha_codigo_acesso: true }
        });
        if (criado.error && !(criado.data && criado.data.user)) {
          const recuperado = await admin.rpc('gestao_marcar_conta_por_email', { p_email: email });
          if (recuperado.error || !recuperado.data || recuperado.data.ok !== true) {
            await liberar();
            return resposta(401, { ok: false, motivo: 'use_google' });
          }
        }
      }
      let marcado = await admin.rpc('gestao_marcar_conta_por_email', { p_email: email });
      if (marcado.error || !marcado.data || marcado.data.ok !== true) {
        marcado = await admin.rpc('gestao_marcar_conta_por_email', { p_email: email });
      }
      if (marcado.error || !marcado.data || marcado.data.ok !== true) {
        await liberar();
        return resposta(500, { ok: false, motivo: 'conta' });
      }
    }

    const link = await admin.auth.admin.generateLink({ type: 'magiclink', email });
    const hashed = link.data && link.data.properties && link.data.properties.hashed_token;
    if (link.error || !hashed) {
      await liberar();
      return resposta(500, { ok: false, motivo: 'sessao' });
    }
    const confirmado = await admin.rpc('gestao_confirmar_codigo', { p_reserva: reserva });
    if (confirmado.error || !confirmado.data || confirmado.data.ok !== true) {
      await liberar();
      return resposta(500, { ok: false, motivo: 'sessao' });
    }
    return resposta(200, { ok: true, hashed_token: hashed });
  } catch (_) {
    await liberar();
    return resposta(500, { ok: false, motivo: 'sessao' });
  }
});
