// Função de borda preparada. Não publicar por este agente.
// A chave de serviço fica só no ambiente do servidor. O cliente nunca a recebe.
// Valida e-mail e código do convite, consome o código e devolve só o hashed_token.

import { createClient } from 'https://esm.sh/@supabase/supabase-js@2.119.0';

const cors = {
  'access-control-allow-origin': '*',
  'access-control-allow-headers': 'authorization, apikey, content-type',
  'content-type': 'application/json; charset=utf-8'
};

function resposta(status: number, corpo: Record<string, unknown>) {
  return new Response(JSON.stringify(corpo), { status, headers: cors });
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors });
  if (req.method !== 'POST') return resposta(405, { ok: false, motivo: 'metodo' });

  const url = Deno.env.get('SUPABASE_URL') || '';
  const servico = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') || '';
  if (!url || !servico) return resposta(503, { ok: false, motivo: 'projeto_nao_configurado' });

  let corpo: { email?: string; codigo?: string } = {};
  try { corpo = await req.json(); } catch (_) { return resposta(400, { ok: false, motivo: 'invalido' }); }
  const email = String(corpo.email || '').trim().toLowerCase();
  const codigo = String(corpo.codigo || '').replace(/\D/g, '');
  if (!email || codigo.length !== 6) return resposta(400, { ok: false, motivo: 'invalido' });

  const admin = createClient(url, servico, { auth: { persistSession: false, autoRefreshToken: false } });
  const conferido = await admin.rpc('gestao_consumir_codigo', { p_email: email, p_codigo: codigo });
  if (conferido.error || !conferido.data || conferido.data.ok !== true) {
    const motivo = conferido.data && conferido.data.motivo ? conferido.data.motivo : 'invalido';
    return resposta(401, { ok: false, motivo });
  }

  const existente = await admin.auth.admin.listUsers({ page: 1, perPage: 200 });
  const achado = (existente.data && existente.data.users || []).find((u) => String(u.email || '').toLowerCase() === email);
  if (!achado) {
    const criado = await admin.auth.admin.createUser({ email, email_confirm: true });
    if (criado.error) return resposta(500, { ok: false, motivo: 'conta' });
  }

  const link = await admin.auth.admin.generateLink({ type: 'magiclink', email });
  const hashed = link.data && link.data.properties && link.data.properties.hashed_token;
  if (link.error || !hashed) return resposta(500, { ok: false, motivo: 'sessao' });
  return resposta(200, { ok: true, hashed_token: hashed });
});
