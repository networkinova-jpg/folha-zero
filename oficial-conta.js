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

function esc(valor) {
  return String(valor == null ? '' : valor).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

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
  return L.podeIniciarGoogleProducao(window.location);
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
  if (acao === 'criar' || acao === 'recuperar') L.guardarVolta(window.location);
  if (acao === 'criar') r = await S.criarConta(supabase, email, senha, window.location);
  else if (acao === 'recuperar') r = await S.recuperarSenha(supabase, email, window.location);
  else r = await S.entrar(supabase, email, senha);
  if (msg) msg.textContent = r.mensagem;
  if (r.ok && r.motivo === 'entrou') {
    const atual = await sessaoAtual(supabase);
    await pintarConta(atual);
    await depoisDoLogin(supabase);
  }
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
  const r = await L.iniciarGoogleProducao(supabase, window.location, (url) => { window.location.assign(url); });
  if (!r.ok && msg) msg.textContent = r.mensagem || 'Não foi possível abrir o Google.';
}

let posicao = null;
let convite = null;
let demoConta = '';

function demoLocal() {
  const host = window.location.hostname;
  if (host !== '127.0.0.1' && host !== 'localhost') return '';
  return new URLSearchParams(window.location.search).get('demo-conta') || '';
}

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
  try {
    convite = await rpc(supabase, 'gestao_meu_convite');
  } catch (_) {
    convite = null;
  }
  desenharGestao();
  await mostrarPapeis(supabase);
  await mostrarConviteGestor(supabase);
}

let conviteGestor = null;

async function mostrarConviteGestor(supabase) {
  const caixa = $('convite-gestor');
  if (!caixa) return;
  caixa.classList.add('hidden');
  if (demoConta === 'gestor-convite') {
    conviteGestor = { pendente: true, codigo: 'demo', empresa_nome: 'Oficina Exemplo' };
  } else if (!supabase || demoConta) {
    return;
  } else {
    try { conviteGestor = await rpc(supabase, 'painel_meu_convite_gestor'); }
    catch (_) { conviteGestor = null; }
  }
  if (!conviteGestor || !conviteGestor.pendente) return;
  caixa.classList.remove('hidden');
  texto('convite-gestor-texto', 'Você foi convidado para ser gestor da empresa ' + (conviteGestor.empresa_nome || '') + '. Depois de aceitar, o Dono confirma e o botão Gestão aparece aqui.');
}

async function aceitarConviteGestor() {
  if (demoConta === 'gestor-convite') {
    texto('gestao-status', 'Convite aceito. O Dono ainda precisa confirmar. Depois disso o botão Gestão aparece.');
    return;
  }
  const supabase = cliente();
  if (!supabase || !conviteGestor || !conviteGestor.codigo) return;
  try {
    await rpc(supabase, 'painel_aceitar_convite', { p_codigo: conviteGestor.codigo });
    texto('gestao-status', 'Convite aceito. O Dono ainda precisa confirmar. Depois disso o botão Gestão aparece.');
    $('convite-gestor').classList.add('hidden');
  } catch (_) {
    texto('gestao-status', 'Não foi possível aceitar o convite de gestor agora.');
  }
}

async function mostrarPapeis(supabase) {
  const caixa = $('conta-papeis');
  const linkGestao = $('link-gestao');
  const linkAdmin = $('link-admin');
  const card = $('gestao-card');
  if (!caixa) return;
  let dono = false;
  if (demoConta === 'dono') dono = true;
  else if (demoConta === 'gestor') dono = false;
  else if (demoConta === 'prestador' || demoConta === 'convite' || demoConta === 'aceito' || demoConta === 'vazio') dono = false;
  else {
    try {
      const eu = await rpc(supabase, 'painel_eu');
      dono = !!(eu && eu.dono);
    } catch (_) { dono = false; }
  }
  const papelPosicao = posicao && posicao.papel;
  const gestor = demoConta === 'gestor' || papelPosicao === 'gerente' || papelPosicao === 'gestor' || papelPosicao === 'equipe' || papelPosicao === 'lider';
  if (linkGestao) linkGestao.hidden = !(gestor || dono);
  if (linkAdmin) linkAdmin.hidden = !dono;
  if ($('link-gestao-topo')) $('link-gestao-topo').hidden = !(gestor || dono);
  if ($('link-admin-topo')) $('link-admin-topo').hidden = !dono;
  if ($('dica-instalar-gestao')) $('dica-instalar-gestao').classList.toggle('hidden', !(gestor || dono));
  texto('conta-papel', papelDaConta(dono, gestor));
  caixa.classList.toggle('hidden', !gestor && !dono);
  if (card) card.classList.toggle('hidden', gestor && !dono);
  if (dono && gestor) texto('conta-papel-texto', 'Você é o proprietário e também gere uma empresa.');
  else if (dono) texto('conta-papel-texto', 'Você é o proprietário. A Gestão aparece para quem for gestor de uma empresa. Convide o gestor pelo e-mail no Painel.');
  else if (gestor) texto('conta-papel-texto', 'Você gere ' + ((posicao && posicao.empresa_nome) || 'uma empresa') + '. A Gestão fica disponível abaixo.');
  else texto('conta-papel-texto', '');
}

function termosHtml() {
  return '<details><summary>Ler os termos</summary>'
    + '<p class="hint">A empresa vê OS, veículo, setor, situação, datas, horas e pausas.</p>'
    + '<p class="hint">Valor, ajudante, desconto, quinzena e observação pessoal nunca saem do celular.</p>'
    + '</details>';
}

function desenharGestao() {
  const funil = $('gestao-funil');
  const box = $('gestao-carros');
  const mais = $('gestao-mais');
  if (!funil || !box) return;
  funil.replaceChildren();
  box.replaceChildren();
  if (mais) mais.classList.add('hidden');
  ['btn-gestao-aparelho', 'btn-gestao-revogar'].forEach((id) => { if ($(id)) $(id).classList.add('hidden'); });
  const papel = posicao && posicao.papel;
  if (papel === 'gerente') {
    texto('gestao-status', '');
    return;
  }
  const pendente = (convite && convite.pendente) || (posicao && posicao.status === 'pendente_consentimento');
  if (pendente) {
    const equipe = (convite && convite.equipe_nome) || (posicao && posicao.equipe_nome) || 'da empresa';
    const empresa = (convite && convite.empresa_nome) || (posicao && posicao.empresa_nome) || 'a empresa';
    if (posicao && posicao.status === 'pendente_consentimento' && posicao.empresa_status === 'arquivada' && !(convite && convite.pendente)) {
      funil.innerHTML = '<p>A empresa ' + esc(posicao.empresa_nome || empresa) + ' foi arquivada antes do consentimento. Toque em Sair desta empresa para poder entrar em outra. Nada é apagado neste celular.</p>';
      if (mais) mais.classList.remove('hidden');
      if ($('btn-gestao-revogar')) {
        $('btn-gestao-revogar').classList.remove('hidden');
        $('btn-gestao-revogar').textContent = 'Sair desta empresa';
      }
      texto('gestao-status', '');
      return;
    }
    funil.innerHTML = '<p>Você foi convidado para participar da equipe ' + esc(equipe) + ' da empresa ' + esc(empresa) + '.</p>'
      + termosHtml()
      + '<button type="button" class="btn primary" id="btn-gestao-aceitar-termos">Aceito e concordo com os termos</button>';
    const botao = $('btn-gestao-aceitar-termos');
    if (botao) botao.addEventListener('click', aceitarEConcordar);
    texto('gestao-status', '');
    return;
  }
  if (posicao && posicao.papel === 'prestador' && posicao.status === 'ativo') {
    const equipe = posicao.equipe_nome || 'sua equipe';
    const arquivada = posicao.empresa_status === 'arquivada';
    funil.innerHTML = arquivada
      ? '<p>A empresa ' + esc(posicao.empresa_nome || '') + ' foi arquivada. O histórico continua guardado. Toque em Sair desta empresa para poder entrar em outra. Nada é apagado neste celular.</p>'
      : '<p>Equipe atual: ' + esc(equipe) + ' da empresa ' + esc(posicao.empresa_nome || '') + '.</p>';
    if (mais) mais.classList.remove('hidden');
    ['btn-gestao-aparelho', 'btn-gestao-revogar'].forEach((id) => { if ($(id)) $(id).classList.remove('hidden'); });
    if ($('btn-gestao-revogar')) $('btn-gestao-revogar').textContent = arquivada ? 'Sair desta empresa' : 'Revogar consentimento';
    if ($('btn-gestao-aceitar')) $('btn-gestao-aceitar').classList.add('hidden');
    if ($('gestao-codigo') && $('gestao-codigo').parentElement) $('gestao-codigo').parentElement.classList.add('hidden');
    Sync.compartilharNovos(localStorage, lerLancamentos());
    const mapa = Sync.escolhas(localStorage);
    lerLancamentos().forEach((entry) => {
      const linha = document.createElement('label');
      linha.className = 'hint';
      const caixa = document.createElement('input');
      caixa.type = 'checkbox';
      caixa.checked = mapa[entry.id] === true;
      caixa.addEventListener('change', () => {
        Sync.marcar(localStorage, entry.id, caixa.checked);
        if (caixa.checked) {
          Sync.tirarRetirada(localStorage, entry.id, posicao && posicao.empresa_id);
          Sync.enfileirar(localStorage, [entry.id]);
        } else {
          Sync.enfileirarRetirada(localStorage, entry.id, posicao && posicao.empresa_id);
        }
        enviarFila();
      });
      linha.appendChild(caixa);
      linha.appendChild(document.createTextNode(' Compartilhar OS ' + (entry.os || '') + ' · ' + (entry.veiculo || '')));
      box.appendChild(linha);
    });
    if (!$('gestao-status') || !$('gestao-status').textContent) {
      texto('gestao-status', 'Os carros compartilhados estão em dia.');
    }
    return;
  }
  const semConta = !demoConta && !posicao;
  funil.innerHTML = semConta
    ? '<p class="hint">Entre na conta para ver se há um convite. O gestor convida pelo e-mail.</p>'
    : '<p class="hint">Nenhum convite agora. O gestor convida pelo e-mail da sua conta.</p>';
  if (mais) mais.classList.remove('hidden');
  if ($('btn-gestao-aceitar')) $('btn-gestao-aceitar').classList.remove('hidden');
  if ($('gestao-codigo') && $('gestao-codigo').parentElement) $('gestao-codigo').parentElement.classList.remove('hidden');
  texto('gestao-status', '');
}

async function aceitarConvite() {
  const supabase = cliente();
  if (!supabase) return;
  try {
    await rpc(supabase, 'gestao_aceitar_convite', { p_codigo: ($('gestao-codigo') && $('gestao-codigo').value || '').trim() });
    await carregarPosicao(supabase);
  } catch (erro) {
    texto('gestao-status', 'Não foi possível aceitar o convite. Confira o código e o e-mail da conta.');
  }
}

async function aceitarEConcordar() {
  if (demoConta) {
    posicao = { papel: 'prestador', status: 'ativo', empresa_nome: 'Oficina Exemplo', equipe_nome: 'Tapeçaria' };
    convite = null;
    Sync.definirPadrao(localStorage, true);
    desenharGestao();
    texto('gestao-status', 'Equipe ativa. Os carros compartilhados estão em dia.');
    return;
  }
  const supabase = cliente();
  if (!supabase) return;
  try {
    if (!posicao || posicao.status !== 'pendente_consentimento') {
      const codigo = (convite && convite.codigo) || ($('gestao-codigo') && $('gestao-codigo').value) || '';
      await rpc(supabase, 'gestao_aceitar_convite', { p_codigo: String(codigo).trim() });
      posicao = await rpc(supabase, 'gestao_minha_posicao');
    }
    await consentir();
  } catch (_) {
    texto('gestao-status', 'Não foi possível aceitar o convite. Confira o e-mail da conta.');
  }
}

async function consentir() {
  const supabase = cliente();
  if (!supabase || !posicao || !posicao.vinculo) return;
  const frase = 'A empresa ' + (posicao.empresa_nome || '') + ' passa a ver OS, veículo, setor, situação, datas, horas e pausas. Valor, ajudante, desconto, quinzena e observação pessoal ficam só no celular.';
  try {
    await rpc(supabase, 'gestao_consentir', { p_vinculo: posicao.vinculo, p_texto: frase, p_confirma: true });
    Sync.definirPadrao(localStorage, true);
    Sync.compartilharNovos(localStorage, lerLancamentos());
    Sync.enfileirar(localStorage, Sync.idsCompartilhados(localStorage, lerLancamentos()));
    const aparelhoOk = await abrirAparelho(supabase, false);
    await carregarPosicao(supabase);
    if (aparelhoOk) await enviarFila();
    else texto('gestao-status', 'Consentimento gravado. Há outro celular ativo nesta conta. Toque em Continuar neste aparelho para este começar a enviar. Nada é apagado.');
  } catch (_) {
    texto('gestao-status', 'O consentimento não foi gravado. Nada mudou nos lançamentos.');
  }
}

async function revogar() {
  const supabase = cliente();
  if (!supabase || !posicao || !posicao.vinculo) return;
  try {
    await rpc(supabase, 'gestao_revogar_vinculo', { p_vinculo: posicao.vinculo });
    texto('gestao-status', posicao.empresa_status === 'arquivada'
      ? 'Você saiu da empresa arquivada. Nada foi apagado neste celular. Agora dá para aceitar outro convite.'
      : 'Vínculo encerrado. Nada foi apagado neste celular.');
    await carregarPosicao(supabase);
  } catch (_) {
    texto('gestao-status', 'Não foi possível revogar agora. Os lançamentos continuam neste aparelho.');
  }
}

async function abrirAparelho(supabase, confirmar) {
  const id = Sync.aparelho(localStorage);
  try {
    const resposta = confirmar
      ? await rpc(supabase, 'gestao_dispositivo_confirmar', { p_dispositivo: id, p_rotulo: 'Folha Zero', p_confirma: true })
      : await rpc(supabase, 'gestao_dispositivo_abrir', { p_dispositivo: id, p_rotulo: 'Folha Zero' });
    if (resposta && (resposta.motivo === 'troca_pendente' || resposta.ok === false)) {
      texto('gestao-status', 'Outro celular está ativo nesta conta. Este aparelho não envia enquanto o outro estiver valendo. Toque em Continuar neste aparelho para trocar. Nada é apagado.');
      return false;
    }
    return true;
  } catch (erro) {
    const msg = String(erro && erro.message || '');
    if (msg.indexOf('troca_pendente') >= 0 || msg.indexOf('aparelho_inativo') >= 0) {
      texto('gestao-status', 'Outro celular está ativo nesta conta. Este aparelho não envia enquanto o outro estiver valendo. Toque em Continuar neste aparelho para trocar. Nada é apagado.');
      return false;
    }
    return false;
  }
}

let enviando = false;
let filaPendente = false;
async function enviarFila() {
  if (enviando) {
    filaPendente = true;
    return;
  }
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
    const pendentes = Sync.fila(localStorage);
    let enviados = 0;
    let falhouEnvio = false;
    let naoSincronizado = false;
    for (const id of pendentes) {
      const entries = lerLancamentos();
      const entry = entries.find((item) => item.id === id);
      if (!entry || !Sync.escolhas(localStorage)[id] || Sync.retiradas(localStorage).indexOf(id) >= 0) { Sync.tirarDaFila(localStorage, id); continue; }
      const marca = entry.updatedAt || 0;
      const ficha = Sync.fichaEnvio(entry);
      try {
        const resposta = await rpc(supabase, 'gestao_enviar_carro', {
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
        if (resposta && (resposta.pulou === true || resposta.status === 'encerrado')) {
          naoSincronizado = true;
          continue;
        }
        const atual = lerLancamentos().find((item) => item.id === id);
        if (atual && (atual.updatedAt || 0) !== marca) {
          filaPendente = true;
          continue;
        }
        Sync.tirarDaFila(localStorage, id);
        enviados += 1;
      } catch (erro) {
        const msg = String(erro && (erro.message || erro.code) || '').toLowerCase();
        if (msg.indexOf('ficha_encerrada') >= 0) {
          naoSincronizado = true;
          continue;
        }
        falhouEnvio = true;
      }
    }
    const retiradas = Sync.retiradasDetalhe(localStorage);
    let retirados = 0;
    for (const item of retiradas) {
      if (item.empresa && posicao.empresa_id && item.empresa !== posicao.empresa_id) continue;
      try {
        const resposta = await rpc(supabase, 'gestao_retirar_carro', {
          p_empresa: item.empresa || posicao.empresa_id,
          p_dispositivo: Sync.aparelho(localStorage),
          p_origem: item.id
        });
        if (resposta && resposta.motivo === 'historico') {
          naoSincronizado = true;
          continue;
        }
        Sync.tirarRetirada(localStorage, item.id, item.empresa || posicao.empresa_id);
        retirados += 1;
      } catch (erro) {
        const msg = String(erro && (erro.message || erro.code) || '').toLowerCase();
        if (msg.indexOf('could not find the function') >= 0 || msg.indexOf('pgrst202') >= 0 || msg.indexOf('schema cache') >= 0) {
          texto('gestao-status', 'O carro saiu deste aparelho. A Gestão só some depois que o banco novo for aplicado. A fila tenta de novo.');
          return;
        }
        falhouEnvio = true;
      }
    }
    if (naoSincronizado) texto('gestao-status', 'Alguns carros não foram sincronizados com a Gestão. A fila tenta de novo.');
    else if (falhouEnvio) texto('gestao-status', 'Parte do envio não saiu agora. A fila guarda o que faltou para tentar de novo.');
    else if (enviados && retirados) texto('gestao-status', enviados + (enviados === 1 ? ' carro enviado' : ' carros enviados') + ' e ' + retirados + (retirados === 1 ? ' retirado' : ' retirados') + ' da Gestão.');
    else if (enviados) texto('gestao-status', enviados === 1 ? '1 carro enviado.' : enviados + ' carros enviados.');
    else if (retirados) texto('gestao-status', retirados === 1 ? '1 carro retirado da Gestão.' : retirados + ' carros retirados da Gestão.');
    else if (!Sync.fila(localStorage).length && !Sync.retiradas(localStorage).length) {
      texto('gestao-status', 'Vínculo ativo com ' + (posicao.empresa_nome || 'a empresa') + '. Os carros marcados estão em dia.');
    }
  } catch (_) {
    texto('gestao-status', 'O envio não saiu agora. A fila guarda o carro para tentar de novo.');
  } finally {
    enviando = false;
    if (filaPendente) {
      filaPendente = false;
      enviarFila();
    }
  }
}

function aoGravar() {
  Sync.compartilharNovos(localStorage, lerLancamentos());
  const ids = Sync.idsCompartilhados(localStorage, lerLancamentos());
  if (ids.length) Sync.enfileirar(localStorage, ids);
  enviarFila();
}

async function depoisDoLogin(supabase) {
  await conferirLicenca(supabase);
  await carregarPosicao(supabase);
  await enviarFila();
}

function desenharLogin() {
  const box = $('acesso-corpo');
  if (!box) return;
  box.innerHTML = '<form id="acesso-form">'
    + '<button type="button" class="btn primary big" data-acesso="google">Entrar com Google</button>'
    + '<label>E-mail<input id="acesso-email" type="email" autocomplete="username"></label>'
    + '<label>Senha<input id="acesso-senha" type="password" autocomplete="current-password"></label>'
    + '<button type="submit" class="btn ghost" data-acesso="email">Entrar com e-mail</button>'
    + '</form><p class="hint" id="acesso-msg"></p>';
}

function iniciais(texto) {
  const partes = String(texto || '').trim().split(/\s+/).filter(Boolean);
  if (!partes.length) return 'FZ';
  if (partes.length === 1) return partes[0].slice(0, 2).toUpperCase();
  return (partes[0][0] + partes[1][0]).toUpperCase();
}

function papelDaConta(dono, gestor) {
  const empresa = (posicao && posicao.empresa_nome) || 'empresa';
  if (dono && gestor) return 'Dono e gestor da ' + empresa;
  if (gestor) return 'Gestor da ' + empresa;
  if (dono) return 'Dono';
  if (posicao && posicao.papel === 'prestador') return 'Prestador';
  return 'Prestador';
}

async function pintarConta(sessao) {
  const perfil = $('conta-perfil');
  const form = $('acesso-form');
  const acoes = $('acesso-acoes');
  const logado = !!sessao;
  if (perfil) perfil.classList.toggle('hidden', !logado);
  if (form) form.classList.toggle('hidden', logado);
  if (acoes) acoes.classList.toggle('hidden', logado);
  const sair = $('btn-sair-conta');
  if (sair) sair.classList.add('hidden');
  if (!logado) return;
  const email = (sessao.user && sessao.user.email) || '';
  const nome = (sessao.user && sessao.user.user_metadata && (sessao.user.user_metadata.full_name || sessao.user.user_metadata.name)) || email || 'Conta';
  texto('conta-nome', nome);
  texto('conta-email', email);
  if ($('conta-avatar')) $('conta-avatar').textContent = iniciais(nome);
}

function aplicarDemo() {
  demoConta = demoLocal();
  if (!demoConta) return false;
  if (demoConta === 'dono') {
    posicao = { papel: 'nenhum' };
    convite = null;
  } else if (demoConta === 'gestor') {
    posicao = { papel: 'gerente', empresa_nome: 'Oficina Exemplo' };
    convite = null;
  } else if (demoConta === 'aceito') {
    posicao = { papel: 'prestador', status: 'ativo', empresa_nome: 'Oficina Exemplo', equipe_nome: 'Tapeçaria' };
    convite = null;
  } else if (demoConta === 'gestor-convite') {
    posicao = { papel: 'nenhum' };
    convite = null;
  } else if (demoConta === 'convite') {
    posicao = { papel: 'nenhum' };
    convite = { pendente: true, codigo: 'demo', equipe_nome: 'Tapeçaria', empresa_nome: 'Oficina Exemplo' };
  } else {
    posicao = { papel: 'nenhum' };
    convite = null;
  }
  desenharGestao();
  mostrarPapeis(null);
  mostrarConviteGestor(null);
  if (demoConta === 'gestor' || demoConta === 'dono' || demoConta === 'prestador' || demoConta === 'aceito') {
    const donoDemo = demoConta === 'dono';
    pintarConta({ user: { email: donoDemo ? 'dono@example.invalid' : 'gestor@example.invalid', user_metadata: { full_name: donoDemo ? 'Dono Exemplo' : (demoConta === 'prestador' || demoConta === 'aceito' ? 'Prestador Exemplo' : 'Gestor Exemplo') } } });
  }
  return true;
}

async function iniciar() {
  globalThis.FolhaOficialConta = true;
  desenharLogin();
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
  if ($('btn-aceitar-gestor')) $('btn-aceitar-gestor').addEventListener('click', aceitarConviteGestor);
  if ($('btn-gestao-consentir')) $('btn-gestao-consentir').addEventListener('click', consentir);
  if ($('btn-gestao-revogar')) $('btn-gestao-revogar').addEventListener('click', revogar);
  if ($('btn-gestao-aparelho')) $('btn-gestao-aparelho').addEventListener('click', async () => {
    const supabaseAtual = cliente();
    if (!supabaseAtual) return;
    texto('gestao-status', '');
    if (await abrirAparelho(supabaseAtual, true)) {
      await enviarFila();
      if (!$('gestao-status') || !$('gestao-status').textContent || /não saiu|Outro celular/.test($('gestao-status').textContent)) {
        texto('gestao-status', 'Este aparelho ficou ativo. Os carros marcados seguem para a Gestão.');
      }
    }
  });
  window.addEventListener('folha-carro-excluido', (ev) => {
    const id = ev && ev.detail && ev.detail.id;
    if (!id) return;
    Sync.marcar(localStorage, id, false);
    Sync.enfileirarRetirada(localStorage, id, posicao && posicao.empresa_id);
    enviarFila();
  });
  if ($('btn-criar-conta')) $('btn-criar-conta').addEventListener('click', () => entrarEmail('criar'));
  if ($('btn-recuperar-senha')) $('btn-recuperar-senha').addEventListener('click', () => entrarEmail('recuperar'));
  async function sairDaConta() {
    const atual = cliente();
    if (atual) { try { await atual.auth.signOut(); } catch (_) {} }
    window.location.reload();
  }
  if ($('btn-sair-conta')) $('btn-sair-conta').addEventListener('click', sairDaConta);
  if ($('btn-sair-perfil')) $('btn-sair-perfil').addEventListener('click', sairDaConta);
  window.addEventListener('folha-conta-gravou', aoGravar);
  window.addEventListener('online', () => enviarFila());
  if (aplicarDemo()) return;
  pintarConta(null);
  if (!supabase) { desenharGestao(); return; }
  const sessaoAntes = await sessaoAtual(supabase);
  if (!sessaoAntes) desenharGestao();
  const sessao = sessaoAntes;
  if (sessao) {
    const volta = L.destinoDaVolta(window.location);
    if (volta) { window.location.replace(volta); return; }
    await pintarConta(sessao);
    await depoisDoLogin(supabase);
  } else {
    let retornando = false;
    const escuta = supabase.auth.onAuthStateChange((evento, novaSessao) => {
      if (evento !== 'SIGNED_IN' || !novaSessao || retornando) return;
      retornando = true;
      setTimeout(() => {
        escuta.data.subscription.unsubscribe();
        const volta = L.destinoDaVolta(window.location);
        if (volta) window.location.replace(volta);
      }, 0);
    });
    await pintarConta(null);
    await conferirLicenca(supabase);
  }
}

iniciar();
