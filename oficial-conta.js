import { createClient } from '@supabase/supabase-js';
import { FOLHA_ZERO_CONFIG } from './folha-zero-config.js';
import './login-google.js';
import './acesso-senha.js';
import './licenca-oficial.js';
import './gestao-sync.js';

const L = globalThis.FolhaLoginGoogle;
const S = globalThis.FolhaAcessoSenha;
const Lic = globalThis.FolhaLicencaOficial;
const Sync = globalThis.FolhaGestaoSync;
const $ = (id) => document.getElementById(id);

function texto(id, valor) {
  const el = $(id);
  if (el) el.textContent = valor == null ? '' : String(valor);
}

function cliente() {
  const cfg = FOLHA_ZERO_CONFIG || {};
  const chave = String(cfg.publishableKey || '');
  if (!cfg.url || !chave.startsWith('sb_publishable_') || /service_role/i.test(chave)) return null;
  return createClient(cfg.url, chave, {
    auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: true, flowType: 'pkce' }
  });
}

function lerLancamentos() {
  try {
    const bruto = localStorage.getItem('folhazero_v1');
    const json = bruto ? JSON.parse(bruto) : null;
    return json && Array.isArray(json.entries) ? json.entries : [];
  } catch (_) {
    return [];
  }
}

function googlePermitido() {
  const href = window.location.href;
  const prod = L.podeIniciarGoogleProducao(window.location);
  if (prod.ok) return prod;
  return L.podeIniciarGoogle(window.location);
}

async function sessaoAtual(supabase) {
  const { data } = await supabase.auth.getSession();
  return data && data.session ? data.session : null;
}

async function conferirLicenca(supabase) {
  const sessao = await sessaoAtual(supabase);
  const aviso = $('aviso-licenca');
  if (!sessao) {
    Lic.aplicar(Lic.decidir({ sessao: null }));
    texto('licenca-resumo', 'Sem login. O app segue liberado neste aparelho.');
    if (aviso) aviso.classList.add('hidden');
    return;
  }
  let dados = null;
  let erroRede = false;
  try {
    const r = await supabase.rpc('painel_minha_licenca');
    if (r.error) erroRede = true;
    else dados = r.data;
  } catch (_) {
    erroRede = true;
  }
  const cache = Lic.ler(localStorage, sessao.user.id);
  const decisao = Lic.decidir({
    sessao: { uid: sessao.user.id },
    dados: dados,
    erroRede: erroRede,
    cache: cache
  });
  if (!erroRede && dados) Lic.gravar(localStorage, sessao.user.id, dados);
  Lic.aplicar(decisao);
  texto('licenca-resumo', decisao.resumo || 'Sem prazo definido');
  if (aviso) {
    aviso.textContent = decisao.aviso || '';
    aviso.classList.toggle('hidden', !decisao.bloqueiaNovo);
  }
}

function bloquearNovo(ev) {
  const r = Lic.bloqueioLocal();
  if (!r || !r.bloqueiaNovo) return;
  ev.preventDefault();
  ev.stopImmediatePropagation();
  texto('licenca-resumo', r.aviso);
}

async function entrarEmail(acao) {
  const supabase = cliente();
  const msg = $('acesso-msg');
  if (!supabase) { if (msg) msg.textContent = 'A chave pública não está disponível.'; return; }
  const email = $('acesso-email') ? $('acesso-email').value : '';
  const senha = $('acesso-senha') ? $('acesso-senha').value : '';
  if ($('acesso-senha')) $('acesso-senha').value = '';
  let r;
  if (acao === 'criar') r = await S.criarConta(supabase, email, senha, window.location);
  else if (acao === 'recuperar') r = await S.recuperarSenha(supabase, email, window.location);
  else r = await S.entrar(supabase, email, senha);
  if (msg) msg.textContent = r.mensagem;
  if (r.ok && r.motivo === 'entrou') await depoisDoLogin(supabase);
}

async function entrarGoogle() {
  const supabase = cliente();
  const msg = $('acesso-msg');
  if (!supabase) return;
  const regra = googlePermitido();
  if (!regra.ok) {
    if (msg) msg.textContent = 'O Google desta página ainda depende do endereço de retorno autorizado.';
    return;
  }
  const r = await L.iniciarGoogle(supabase, window.location, (url) => { window.location.assign(url); });
  if (!r.ok && msg) msg.textContent = r.mensagem || 'Não foi possível abrir o Google.';
}

let posicao = null;

async function rpc(supabase, nome, args) {
  const { data, error } = await supabase.rpc(nome, args || {});
  if (error) throw error;
  return data;
}

async function carregarPosicao(supabase) {
  try {
    posicao = await rpc(supabase, 'gestao_minha_posicao');
  } catch (_) {
    posicao = null;
    texto('gestao-status', 'Não foi possível ler o vínculo agora. Os lançamentos continuam neste aparelho.');
    return;
  }
  desenharGestao();
}

function desenharGestao() {
  const box = $('gestao-carros');
  if (!box) return;
  box.replaceChildren();
  if (!posicao || posicao.papel === 'nenhum') {
    texto('gestao-status', 'Sem vínculo. Aceite o código do convite com o e-mail da conta. Só uma empresa fica ativa.');
    return;
  }
  if (posicao.papel === 'gerente') {
    texto('gestao-status', 'Esta conta é gerente de ' + (posicao.empresa_nome || 'sua empresa') + '. Abra a Gestão para ver a produção.');
    return;
  }
  if (posicao.status === 'pendente_consentimento') {
    texto('gestao-status', 'Convite aceito. Confirme o consentimento para a empresa ' + (posicao.empresa_nome || '') + '.');
    return;
  }
  if (posicao.status !== 'ativo') {
    texto('gestao-status', 'O vínculo não está ativo. Nada foi apagado neste celular.');
    return;
  }
  texto('gestao-status', 'Vínculo ativo com ' + (posicao.empresa_nome || 'a empresa') + '. Marque cada carro que a empresa pode ver.');
  const mapa = Sync.escolhas(localStorage);
  lerLancamentos().forEach((entry) => {
    const linha = document.createElement('label');
    linha.className = 'hint';
    const caixa = document.createElement('input');
    caixa.type = 'checkbox';
    caixa.checked = !!mapa[entry.id];
    caixa.addEventListener('change', () => {
      Sync.marcar(localStorage, entry.id, caixa.checked);
      if (caixa.checked) Sync.enfileirar(localStorage, [entry.id]);
      enviarFila();
    });
    linha.appendChild(caixa);
    linha.appendChild(document.createTextNode(' OS ' + (entry.os || '') + ' · ' + (entry.veiculo || '') + ' · ' + (entry.setor || '')));
    box.appendChild(linha);
  });
}

async function aceitarConvite() {
  const supabase = cliente();
  if (!supabase) return;
  try {
    await rpc(supabase, 'gestao_aceitar_convite', { p_codigo: ($('gestao-codigo') && $('gestao-codigo').value || '').trim() });
    texto('gestao-status', 'Convite aceito. Agora confirme o consentimento.');
    await carregarPosicao(supabase);
  } catch (erro) {
    texto('gestao-status', 'Não foi possível aceitar o convite. Confira o código e o e-mail da conta.');
  }
}

async function consentir() {
  const supabase = cliente();
  if (!supabase || !posicao || !posicao.vinculo) return;
  const frase = 'A empresa ' + (posicao.empresa_nome || '') + ' passa a ver OS, veículo, setor, situação, datas, horas e pausas. Valor, ajudante, desconto, quinzena e observação pessoal ficam só no celular.';
  try {
    await rpc(supabase, 'gestao_consentir', { p_vinculo: posicao.vinculo, p_texto: frase, p_confirma: true });
    await abrirAparelho(supabase, false);
    await carregarPosicao(supabase);
  } catch (_) {
    texto('gestao-status', 'O consentimento não foi gravado. Nada mudou nos lançamentos.');
  }
}

async function revogar() {
  const supabase = cliente();
  if (!supabase || !posicao || !posicao.vinculo) return;
  try {
    await rpc(supabase, 'gestao_revogar_vinculo', { p_vinculo: posicao.vinculo });
    texto('gestao-status', 'Vínculo encerrado. Nada foi apagado neste celular.');
    await carregarPosicao(supabase);
  } catch (_) {
    texto('gestao-status', 'Não foi possível revogar agora. Os lançamentos continuam neste aparelho.');
  }
}

async function abrirAparelho(supabase, confirmar) {
  const id = Sync.aparelho(localStorage);
  try {
    if (confirmar) await rpc(supabase, 'gestao_dispositivo_confirmar', { p_dispositivo: id, p_rotulo: 'Folha Zero', p_confirma: true });
    else await rpc(supabase, 'gestao_dispositivo_abrir', { p_dispositivo: id, p_rotulo: 'Folha Zero' });
    return true;
  } catch (erro) {
    const msg = String(erro && erro.message || '');
    if (msg.indexOf('troca_pendente') >= 0) {
      texto('gestao-status', 'Outro celular está ativo. Toque em Continuar neste aparelho para trocar. Nada é apagado.');
      return false;
    }
    return false;
  }
}

let enviando = false;
async function enviarFila() {
  if (enviando) return;
  const supabase = cliente();
  if (!supabase || !posicao || posicao.papel !== 'prestador' || posicao.status !== 'ativo') return;
  if (navigator.onLine === false) {
    texto('gestao-status', 'Sem internet. O envio ficou na fila e sai quando a conexão voltar.');
    return;
  }
  enviando = true;
  try {
    const aparelhoOk = await abrirAparelho(supabase, false);
    if (!aparelhoOk) return;
    const entries = lerLancamentos();
    const pendentes = Sync.fila(localStorage);
    for (const id of pendentes) {
      const entry = entries.find((item) => item.id === id);
      if (!entry || !Sync.escolhas(localStorage)[id]) { Sync.tirarDaFila(localStorage, id); continue; }
      const ficha = Sync.fichaEnvio(entry);
      await rpc(supabase, 'gestao_enviar_carro', {
        p_empresa: posicao.empresa_id,
        p_dispositivo: Sync.aparelho(localStorage),
        p_origem: ficha.origem,
        p_os: ficha.os,
        p_veiculo: ficha.veiculo,
        p_setor: ficha.setor,
        p_situacao: ficha.situacao,
        p_data_inicio: ficha.dataInicio,
        p_hora_inicio: ficha.horaInicio,
        p_data_termino: ficha.dataTermino,
        p_hora_termino: ficha.horaTermino,
        p_pausas: ficha.pausas
      });
      Sync.tirarDaFila(localStorage, id);
    }
    if (!Sync.fila(localStorage).length) texto('gestao-status', 'Vínculo ativo com ' + (posicao.empresa_nome || 'a empresa') + '. Os carros marcados estão em dia.');
  } catch (_) {
    texto('gestao-status', 'O envio não saiu agora. A fila guarda o carro para tentar de novo.');
  } finally {
    enviando = false;
  }
}

function aoGravar() {
  const ids = Sync.idsCompartilhados(localStorage, lerLancamentos());
  if (ids.length) Sync.enfileirar(localStorage, ids);
  enviarFila();
}

async function depoisDoLogin(supabase) {
  await conferirLicenca(supabase);
  await carregarPosicao(supabase);
  await enviarFila();
}

async function iniciar() {
  globalThis.FolhaOficialConta = true;
  const supabase = cliente();
  const card = $('acesso-card');
  if (card) {
    card.addEventListener('submit', (ev) => {
      ev.preventDefault();
      ev.stopImmediatePropagation();
      entrarEmail('entrar');
    }, true);
    card.addEventListener('click', (ev) => {
      const btn = ev.target.closest('[data-acesso="google"]');
      if (!btn) return;
      ev.preventDefault();
      ev.stopImmediatePropagation();
      entrarGoogle();
    }, true);
  }
  ['p-lancar'].forEach((id) => {
    const el = $(id);
    if (el) el.addEventListener('click', bloquearNovo, true);
  });
  document.querySelectorAll('[data-view="lancar"]').forEach((el) => el.addEventListener('click', bloquearNovo, true));
  const form = $('form-lanc');
  if (form) form.addEventListener('submit', bloquearNovo, true);
  if ($('btn-gestao-aceitar')) $('btn-gestao-aceitar').addEventListener('click', aceitarConvite);
  if ($('btn-gestao-consentir')) $('btn-gestao-consentir').addEventListener('click', consentir);
  if ($('btn-gestao-revogar')) $('btn-gestao-revogar').addEventListener('click', revogar);
  if ($('btn-gestao-aparelho')) $('btn-gestao-aparelho').addEventListener('click', async () => {
    const supabaseAtual = cliente();
    if (supabaseAtual && await abrirAparelho(supabaseAtual, true)) await enviarFila();
  });
  if ($('btn-criar-conta')) $('btn-criar-conta').addEventListener('click', () => entrarEmail('criar'));
  if ($('btn-recuperar-senha')) $('btn-recuperar-senha').addEventListener('click', () => entrarEmail('recuperar'));
  window.addEventListener('folha-conta-gravou', aoGravar);
  window.addEventListener('online', () => enviarFila());
  if (!supabase) return;
  const sessao = await sessaoAtual(supabase);
  if (sessao) await depoisDoLogin(supabase);
  else await conferirLicenca(supabase);
}

iniciar();
