import { createClient } from '@supabase/supabase-js';
import { FOLHA_ZERO_TESTE } from './acesso-teste-config.js';
import './login-google.js';
import './acesso-senha.js';
import './admin-painel-logica.js';
import './gestao-marca.js';
import './acesso-codigo.js';

const L = globalThis.FolhaLoginGoogle;
const S = globalThis.FolhaAcessoSenha;
const R = globalThis.FolhaPainelLogica;
const M = globalThis.FolhaGestaoMarca;
const C = globalThis.FolhaAcessoCodigo;
const $ = (id) => document.getElementById(id);
let telaAtual = 'inicio';
let supabaseAtual = null;
let cacheListas = { pessoas: [], avulsos: [], empresas: [], pedidos: [] };
let codigoAcessoAtual = { email: '', codigo: '', link: '' };
let toastTimer = 0;

function texto(id, valor) {
  const el = $(id);
  if (el) el.textContent = valor == null ? '' : String(valor);
}

function cliente() {
  const cfg = FOLHA_ZERO_TESTE || {};
  const chave = cfg.publishableKey || '';
  if (!cfg.url || !chave.startsWith('sb_publishable_') || /service_role/i.test(chave)) return null;
  return createClient(cfg.url, chave, {
    auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: true, flowType: 'pkce' }
  });
}

function mostrar(tipo) {
  if (tipo === 'dono') {
    aplicarVista({ sessao: true, dono: true });
    return;
  }
  if (tipo === 'recusa' || tipo === 'sessao_expirada' || tipo === 'erro_temporario' || tipo === 'sql_ausente' || tipo === 'entrada') {
    texto('chip-conta', '');
    if (tipo === 'recusa') aplicarVista({ sessao: true, dono: false });
    else if (tipo === 'sessao_expirada') aplicarVista({ sessao: true, dono: false, situacao: 'sessao_expirada' });
    else if (tipo === 'erro_temporario' || tipo === 'sql_ausente') aplicarVista({ sessao: true, dono: false, situacao: 'erro_temporario' });
    else aplicarVista({ sessao: false, dono: false });
    return;
  }
  const frase = fraseFalhaPainel(tipo, 'Não foi possível concluir agora. Tente de novo.', 'Não foi possível concluir agora. Tente de novo.');
  if (frase) avisar(frase);
}

function avisar(msg) {
  const el = $('ux-toast');
  if (!el) return;
  el.textContent = msg;
  el.classList.remove('hidden');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.classList.add('hidden'), 5000);
}

function selo(status) {
  const s = String(status || '').toLowerCase();
  const el = document.createElement('span');
  let cor = 'ux-mut';
  if (s === 'ativo' || s === 'ativa' || s === 'aprovado') cor = 'ux-ok';
  else if (s.indexOf('degust') >= 0 || s === 'pendente' || s === 'rascunho' || s === 'suspenso' || s === 'suspensa') cor = 'ux-warn';
  else if (s === 'revogado' || s === 'revogada' || s === 'vencida' || s === 'recusado') cor = 'ux-err';
  el.className = 'ux-selo ' + cor;
  el.textContent = status || 'sem status';
  return el;
}

function tabelaSimples(caixa, colunas, linhas, vazioTexto, acoesPorLinha) {
  if (!caixa) return;
  caixa.replaceChildren();
  if (!linhas.length) {
    vazio(caixa, vazioTexto);
    return;
  }
  const wrap = document.createElement('div');
  wrap.className = 'ux-tabela-wrap';
  const tabela = document.createElement('table');
  tabela.className = 'ux-tabela';
  const cab = document.createElement('thead');
  const trh = document.createElement('tr');
  colunas.concat(acoesPorLinha ? ['Ações'] : []).forEach((nome) => {
    const th = document.createElement('th');
    th.textContent = nome;
    trh.appendChild(th);
  });
  cab.appendChild(trh);
  tabela.appendChild(cab);
  const corpo = document.createElement('tbody');
  linhas.forEach((valores, indice) => {
    const tr = document.createElement('tr');
    valores.forEach((valor) => {
      const td = document.createElement('td');
      td.textContent = valor == null ? '' : String(valor);
      tr.appendChild(td);
    });
    if (acoesPorLinha) {
      const td = document.createElement('td');
      acoesPorLinha(indice).forEach((acao) => td.appendChild(acao));
      tr.appendChild(td);
    }
    corpo.appendChild(tr);
  });
  tabela.appendChild(corpo);
  wrap.appendChild(tabela);
  caixa.appendChild(wrap);
}

function vazio(caixa, msg) {
  const p = document.createElement('p');
  p.className = 'empty';
  p.textContent = msg;
  caixa.appendChild(p);
}

function cartao() {
  const el = document.createElement('div');
  el.className = 'ux-item';
  return el;
}

function aplicarVista(estado) {
  const v = R.vista(estado.sessao, estado.dono, telaAtual, estado.situacao);
  $('tela-entrada').classList.toggle('hidden', !v.entrada);
  $('st-recusa').classList.toggle('hidden', !v.recusa);
  $('st-expirada').classList.toggle('hidden', !v.expirada);
  $('st-temporario').classList.toggle('hidden', !v.temporario);
  $('painel').classList.toggle('hidden', !v.painel);
  $('painel').classList.toggle('com-menu', !!v.painel);
  R.TELAS.forEach((nome) => {
    const bloco = document.getElementById('tela-' + nome);
    if (!bloco || nome === 'entrada') return;
    bloco.classList.toggle('hidden', !v.painel || v.tela !== nome);
  });
  document.querySelectorAll('[data-tela]').forEach((botao) => {
    botao.classList.toggle('primary', botao.getAttribute('data-tela') === v.tela);
  });
}

function linha(partes) {
  const p = document.createElement('p');
  p.className = 'hint';
  p.textContent = partes.filter(Boolean).join(' · ');
  return p;
}

async function rpc(supabase, nome, args) {
  const { data, error } = await supabase.rpc(nome, args || {});
  if (error) throw error;
  return data;
}

async function renovar(supabase) {
  try {
    const renovada = await supabase.auth.refreshSession();
    return !!(renovada && !renovada.error && renovada.data && renovada.data.session);
  } catch (_) {
    return false;
  }
}

function criarChamada(supabase) {
  let renovou = false;
  return async function chamar(nome, args) {
    try {
      return { ok: true, data: await rpc(supabase, nome, args) };
    } catch (erro) {
      const tipo = R.classificarErro(erro);
      if (tipo === 'sessao_expirada' && !renovou) {
        renovou = true;
        if (await renovar(supabase)) {
          try { return { ok: true, data: await rpc(supabase, nome, args) }; }
          catch (erro2) { return { ok: false, tipo: R.classificarErro(erro2) }; }
        }
        return { ok: false, tipo: 'sessao_expirada' };
      }
      return { ok: false, tipo: tipo };
    }
  };
}

async function carregar(supabase) {
  const chamar = criarChamada(supabase);
  const resumoR = await chamar('painel_resumo');
  if (!resumoR.ok) return mostrar(resumoR.tipo);
  const resumo = R.contadores(resumoR.data);
  texto('n-pedidos', resumo.pedidos);
  texto('n-avulsos', resumo.avulsos);
  texto('n-empresas', resumo.empresas);
  texto('n-vencem', resumo.vencem);
  texto('n-ativas', resumo.pessoas);
  texto('n-alertas', (Number(resumo.pedidos) || 0) + (Number(resumo.vencem) || 0));
  texto('n-carros', resumo.carros);
  texto('c-pedidos', resumo.pedidos);
  const euR = await chamar('painel_eu');
  if (!euR.ok) return mostrar(euR.tipo);
  const eu = euR.data;
  texto('chip-conta', eu && eu.email ? eu.email : 'Proprietário');
  texto('st-conta', eu && eu.dono
    ? 'Você é o proprietário. Esta conta não tem prazo. E-mail da sessão: ' + (eu.email || 'não informado')
    : R.FRASE_RECUSA);
  const pedidosR = await chamar('painel_listar_pedidos');
  if (!pedidosR.ok) return mostrar(pedidosR.tipo);
  cacheListas.pedidos = pedidosR.data || [];
  desenharPedidos(supabase);
  const avulsosR = await chamar('painel_listar_avulsos');
  if (!avulsosR.ok) return mostrar(avulsosR.tipo);
  cacheListas.avulsos = avulsosR.data || [];
  desenharAvulsos(supabase);
  const empresasR = await chamar('painel_listar_empresas');
  if (!empresasR.ok) return mostrar(empresasR.tipo);
  cacheListas.empresas = empresasR.data || [];
  desenharEmpresas(supabase);
  const pessoasR = await chamar('painel_listar_pessoas');
  if (!pessoasR.ok) return mostrar(pessoasR.tipo);
  cacheListas.pessoas = pessoasR.data || [];
  desenharPessoas();
  const ativosR = await chamar('painel_listar_usuarios_ativos');
  if (!ativosR.ok && (ativosR.tipo === 'recusa' || ativosR.tipo === 'sessao_expirada')) return mostrar(ativosR.tipo);
  desenharAtivos(ativosR);
  const convitesR = await chamar('painel_listar_convites');
  if (!convitesR.ok) return mostrar(convitesR.tipo);
  const convites = convitesR.data;
  desenharConviteGestor(convites);
  desenharLicencas(supabase);
  const caixaConvites = $('lista-convites');
  caixaConvites.replaceChildren();
  if (!(convites || []).length) vazio(caixaConvites, 'Nenhum convite ainda. Crie um código e envie você mesmo.');
  tabelaSimples($('tabela-convites'), ['E-mail', 'Tipo', 'Status'], (convites || []).map((item) => [item.email || 'Sem e-mail', item.tipo || '', item.status || '']), 'Nenhum convite ainda. Crie um convite e envie você mesmo.', (indice) => {
    const item = (convites || [])[indice];
    if (!item || item.status !== 'rascunho') return [];
    const acoes = [];
    if (item.codigo) {
      acoes.push(botao('Copiar código do convite', async () => {
        try { await navigator.clipboard.writeText(item.codigo); texto('st-convite', 'Código do convite copiado. Não é o código de acesso de 6 números.'); }
        catch (_) { texto('st-convite', 'Não foi possível copiar o código do convite. Tente de novo.'); }
      }));
    }
    if (item.tipo === 'gerente') acoes.push(botao('Gerar código de acesso', () => gerarCodigoPainel(item)));
    acoes.push(botao('Editar', () => editarConvite(supabaseAtual, item)));
    acoes.push(botao('Excluir', () => {
      if (!window.confirm('Excluir o convite de ' + (item.email || '') + '?')) return;
      return cancelarConvitePainel(item);
    }));
    return acoes;
  });
  (convites || []).forEach((item) => {
    const bloco = cartao();
    const topo = document.createElement('div');
    topo.className = 'ux-linha';
    const nome = document.createElement('b');
    nome.textContent = item.email || 'Sem e-mail';
    topo.appendChild(nome);
    topo.appendChild(selo(item.status));
    bloco.appendChild(topo);
    bloco.appendChild(linha([item.tipo]));
    if (item.status === 'rascunho' && item.codigo) {
      bloco.appendChild(botao('Copiar código do convite', async () => {
        try { await navigator.clipboard.writeText(item.codigo); texto('st-convite', 'Código do convite copiado. Não é o código de acesso de 6 números.'); }
        catch (_) { texto('st-convite', 'Não foi possível copiar o código do convite. Tente de novo.'); }
      }));
    }
    if (item.tipo === 'gerente' && item.status === 'rascunho') {
      bloco.appendChild(botao('Gerar código de acesso', () => gerarCodigoPainel(item)));
    }
    if (item.status === 'rascunho') {
      bloco.appendChild(botao('Editar', () => editarConvite(supabaseAtual, item)));
      bloco.appendChild(botao('Excluir', () => {
        if (!window.confirm('Excluir o convite de ' + (item.email || '') + '?')) return;
        return cancelarConvitePainel(item);
      }));
    }
    caixaConvites.appendChild(bloco);
  });
}

function desenharPedidos(supabase) {
  const caixa = $('lista-pedidos');
  caixa.replaceChildren();
  if (!cacheListas.pedidos.length) vazio(caixa, 'Nenhum pedido esperando.');
  cacheListas.pedidos.forEach((item) => {
    const bloco = cartao();
    const topo = document.createElement('div');
    topo.className = 'ux-linha';
    const nome = document.createElement('b');
    nome.textContent = item.nome || item.email || 'Sem nome';
    topo.appendChild(nome);
    topo.appendChild(selo(item.status));
    bloco.appendChild(topo);
    bloco.appendChild(linha([item.email, item.tipo]));
    if (item.status === 'pendente') {
      const acoes = document.createElement('div');
      acoes.className = 'actions';
      acoes.appendChild(botao('Aprovar', () => decidir(supabase, item.id, true)));
      acoes.appendChild(botao('Recusar', () => decidir(supabase, item.id, false)));
      bloco.appendChild(acoes);
    }
    caixa.appendChild(bloco);
  });
}

function desenharAvulsos(supabase) {
  const caixa = $('lista-avulsos');
  caixa.replaceChildren();
  if (!cacheListas.avulsos.length) vazio(caixa, 'Nenhuma pessoa avulsa nesta lista.');
  cacheListas.avulsos.forEach((item) => {
    const bloco = cartao();
    const topo = document.createElement('div');
    topo.className = 'ux-linha';
    const nome = document.createElement('b');
    nome.textContent = item.nome || item.email || 'Sem nome';
    topo.appendChild(nome);
    topo.appendChild(selo(item.status));
    bloco.appendChild(topo);
    bloco.appendChild(linha([
      item.email,
      item.degustacao_fim ? 'degustação até ' + item.degustacao_fim : '',
      item.licenca_validade ? 'licença até ' + item.licenca_validade : 'sem licença',
      item.copia_existe ? 'backup ' + (item.copia_atualizado_em || '') : 'sem backup'
    ]));
    bloco.appendChild(acoesAvulso(supabase, item));
    caixa.appendChild(bloco);
  });
}

function acoesAvulso(supabase, item) {
  const acoes = document.createElement('div');
  acoes.className = 'actions';
  const validade = document.createElement('input');
  validade.type = 'date';
  const rotulo = document.createElement('label');
  rotulo.textContent = 'Data da licença';
  rotulo.appendChild(validade);
  acoes.appendChild(rotulo);
  acoes.appendChild(botao('Marcar licença', () => {
    if (!validade.value) return avisar('Escolha a data da licença.');
    return agir(supabase, 'painel_licenciar_avulso', { p_user: item.user_id, p_validade: validade.value });
  }));
  acoes.appendChild(botao('Degustação de 20 dias', () => agir(supabase, 'painel_degustar_avulso', { p_user: item.user_id })));
  acoes.appendChild(botao('Suspender', () => {
    if (!window.confirm('Suspender esta pessoa?')) return;
    return agir(supabase, 'painel_situacao_avulso', { p_user: item.user_id, p_status: 'suspenso' });
  }));
  acoes.appendChild(botao('Revogar', () => {
    if (!window.confirm('Revogar esta pessoa?')) return;
    return agir(supabase, 'painel_situacao_avulso', { p_user: item.user_id, p_status: 'revogado' });
  }));
  return acoes;
}

function rotuloConvite(status) {
  if (status === 'aceito') return 'aceito';
  if (status === 'rascunho') return 'enviado';
  return status || 'sem status';
}

function nomeEmpresaChave(nome) {
  return String(nome || '').trim().replace(/\s+/g, ' ').toLowerCase();
}

function empresaPeloNome(nome) {
  const chave = nomeEmpresaChave(nome);
  return (cacheListas.empresas || []).find((item) => nomeEmpresaChave(item.nome) === chave) || null;
}

function desenharConviteGestor(convites) {
  const lista = $('lista-gestor');
  if (!lista) return;
  lista.replaceChildren();
  const gestores = (convites || []).filter((item) => item.tipo === 'gerente');
  if (!gestores.length) vazio(lista, 'Nenhum convite de gestor ainda.');
  gestores.forEach((item) => {
    const bloco = cartao();
    const nome = document.createElement('b');
    nome.textContent = item.email || 'Sem e-mail';
    bloco.appendChild(nome);
    bloco.appendChild(selo(rotuloConvite(item.status)));
    lista.appendChild(bloco);
  });
}

function origemPainel() {
  return window.location.origin + window.location.pathname.replace(/admin\.html$/, '').replace(/\/admin\/?$/, '/');
}

function empresaMarcaAtual() {
  const id = $('marca-empresa') && $('marca-empresa').value;
  return (cacheListas.empresas || []).find((item) => item.id === id) || null;
}

function atualizarLinkGestao() {
  const item = empresaMarcaAtual();
  const link = item ? M.linkGestao(origemPainel(), item.slug || M.slugLimpo(item.nome)) : '';
  texto('link-gestao-texto', link || 'Escolha a empresa para ver o link.');
  if ($('marca-cor') && item && M.corOk(item.cor)) $('marca-cor').value = item.cor;
  if ($('codigo-email') && item && item.gerente_email && !$('codigo-email').value) $('codigo-email').value = item.gerente_email;
}

function desenharMarca(supabase) {
  const sel = $('marca-empresa');
  if (!sel) return;
  const atual = sel.value;
  sel.replaceChildren();
  (cacheListas.empresas || []).filter((item) => R.empresaAceita(item.nome) && item.status !== 'arquivada').forEach((item) => {
    const op = document.createElement('option');
    op.value = item.id;
    op.textContent = item.nome || 'Sem nome';
    sel.appendChild(op);
  });
  if (atual) sel.value = atual;
  atualizarLinkGestao();
  if (sel && !sel.dataset.ligado) {
    sel.dataset.ligado = '1';
    sel.addEventListener('change', atualizarLinkGestao);
  }
  const salvar = $('btn-marca-salvar');
  if (salvar && !salvar.dataset.ligado) {
    salvar.dataset.ligado = '1';
    salvar.addEventListener('click', () => salvarMarca(supabaseAtual || supabase));
  }
  const removerLogo = $('btn-marca-logo-remover');
  if (removerLogo && !removerLogo.dataset.ligado) {
    removerLogo.dataset.ligado = '1';
    removerLogo.addEventListener('click', () => salvarMarca(supabaseAtual || supabase, { removerLogo: true }));
  }
  const corPadrao = $('btn-marca-cor-padrao');
  if (corPadrao && !corPadrao.dataset.ligado) {
    corPadrao.dataset.ligado = '1';
    corPadrao.addEventListener('click', () => salvarMarca(supabaseAtual || supabase, { corPadrao: true }));
  }
  const copiar = $('btn-link-copiar');
  if (copiar && !copiar.dataset.ligado) {
    copiar.dataset.ligado = '1';
    copiar.addEventListener('click', async () => {
      const link = $('link-gestao-texto').textContent;
      try { await navigator.clipboard.writeText(link); texto('st-marca', 'Link copiado.'); }
      catch (_) { texto('st-marca', link); }
    });
  }
  const zap = $('btn-link-whatsapp');
  if (zap && !zap.dataset.ligado) {
    zap.dataset.ligado = '1';
    zap.addEventListener('click', () => {
      const link = $('link-gestao-texto').textContent;
      window.open('https://wa.me/?text=' + encodeURIComponent('Link da Gestão: ' + link), '_blank', 'noopener');
    });
  }
  ligarCodigoPainel();
}

function ligarCodigoPainel() {
  const gerar = $('btn-codigo-gerar');
  if (gerar && !gerar.dataset.ligado) {
    gerar.dataset.ligado = '1';
    gerar.addEventListener('click', () => gerarCodigoPainel());
  }
  const revogar = $('btn-codigo-revogar');
  if (revogar && !revogar.dataset.ligado) {
    revogar.dataset.ligado = '1';
    revogar.addEventListener('click', () => revogarCodigoPainel());
  }
  const copiar = $('btn-codigo-copiar');
  if (copiar && !copiar.dataset.ligado) {
    copiar.dataset.ligado = '1';
    copiar.addEventListener('click', async () => {
      try { await navigator.clipboard.writeText(codigoAcessoAtual.codigo); texto('st-codigo-acesso', 'Código copiado.'); }
      catch (_) { texto('st-codigo-acesso', 'Código de acesso: ' + codigoAcessoAtual.codigo); }
    });
  }
  const zap = $('btn-codigo-whatsapp');
  if (zap && !zap.dataset.ligado) {
    zap.dataset.ligado = '1';
    zap.addEventListener('click', () => {
      window.open(C.linkWhatsApp(codigoAcessoAtual.link, codigoAcessoAtual.email, codigoAcessoAtual.codigo), '_blank', 'noopener');
    });
  }
}

function mostrarCodigoGerado(email, codigo, link) {
  codigoAcessoAtual = { email: email, codigo: codigo, link: link };
  const frase = 'Código de acesso: ' + codigo + '. Vale 2 horas. Copie ou abra o WhatsApp. Nada foi enviado sozinho. Não é o código do convite.';
  texto('st-codigo-acesso', frase);
  texto('st-convite', frase);
  if ($('btn-codigo-copiar')) $('btn-codigo-copiar').classList.remove('hidden');
  if ($('btn-codigo-whatsapp')) $('btn-codigo-whatsapp').classList.remove('hidden');
  const statusConvite = $('st-convite');
  if (statusConvite && statusConvite.parentElement) {
    let caixa = $('acoes-codigo-convite');
    if (!caixa) {
      caixa = document.createElement('div');
      caixa.id = 'acoes-codigo-convite';
      caixa.className = 'actions';
      statusConvite.parentElement.appendChild(caixa);
    }
    caixa.replaceChildren();
    caixa.appendChild(botao('Copiar código de acesso', async () => {
      try { await navigator.clipboard.writeText(codigoAcessoAtual.codigo); texto('st-convite', 'Código de acesso copiado.'); }
      catch (_) { texto('st-convite', frase); }
    }));
    caixa.appendChild(botao('Enviar código de acesso no WhatsApp', () => {
      window.open(C.linkWhatsApp(codigoAcessoAtual.link, codigoAcessoAtual.email, codigoAcessoAtual.codigo), '_blank', 'noopener');
    }));
  }
}

async function gerarCodigoPainel(convite) {
  const item = empresaMarcaAtual() || (cacheListas.empresas || []).find((empresa) => empresa.gerente_email === (convite && convite.email)) || null;
  const email = (convite && convite.email) || ($('codigo-email') && $('codigo-email').value) || (item && item.gerente_email) || '';
  if (!item) { texto('st-codigo-acesso', 'Escolha a empresa.'); return; }
  if (!email) { texto('st-codigo-acesso', 'Digite o e-mail do convite.'); return; }
  const link = M.linkGestao(origemPainel(), item.slug || M.slugLimpo(item.nome));
  if (!supabaseAtual || demoPainel() || ($('st-demo-painel') && !$('st-demo-painel').classList.contains('hidden'))) {
    mostrarCodigoGerado(email, '123456', link);
    texto('st-codigo-acesso', 'Exemplo local. Código de acesso: 123456. Vale 2 horas.');
    return;
  }
  const r = await criarChamada(supabaseAtual)('painel_gerar_codigo_acesso', { p_empresa: item.id, p_email: email });
  if (!r.ok) { texto('st-codigo-acesso', 'Não foi possível gerar o código. Se a conta já existe, a pessoa entra com Google e aceita o convite.'); return; }
  mostrarCodigoGerado(email, r.data && r.data.codigo, link);
}

async function revogarCodigoPainel() {
  const item = empresaMarcaAtual();
  const email = ($('codigo-email') && $('codigo-email').value) || (item && item.gerente_email) || '';
  if (!item || !email) { texto('st-codigo-acesso', 'Escolha a empresa e o e-mail.'); return; }
  if (!supabaseAtual || demoPainel() || ($('st-demo-painel') && !$('st-demo-painel').classList.contains('hidden'))) { texto('st-codigo-acesso', 'Exemplo local. Código revogado.'); return; }
  const r = await criarChamada(supabaseAtual)('painel_revogar_codigo_acesso', { p_empresa: item.id, p_email: email });
  if (!r.ok) { texto('st-codigo-acesso', 'Não foi possível revogar o código agora.'); return; }
  codigoAcessoAtual = { email: '', codigo: '', link: '' };
  texto('st-codigo-acesso', 'Código revogado. Gere outro se precisar.');
}

async function salvarMarca(supabase, opcoes) {
  const escolha = opcoes || {};
  const item = empresaMarcaAtual();
  if (!item) { texto('st-marca', 'Escolha a empresa.'); return; }
  const cor = escolha.corPadrao ? '' : $('marca-cor').value;
  const arquivo = $('marca-logo-arquivo') && $('marca-logo-arquivo').files && $('marca-logo-arquivo').files[0];
  if (arquivo && !escolha.removerLogo) {
    if (arquivo.size > 307200) { texto('st-marca', 'O logo precisa ter até 300 KB.'); return; }
    if (!/^image\/(png|jpeg|webp)$/.test(arquivo.type)) { texto('st-marca', 'Use um logo PNG, JPG ou WEBP.'); return; }
  }
  if (!supabase || demoPainel() || ($('st-demo-painel') && !$('st-demo-painel').classList.contains('hidden'))) {
    item.cor = escolha.corPadrao ? '#0f5c4a' : cor;
    if (escolha.removerLogo) item.logo_path = '';
    else if (arquivo) item.logo_path = 'icons/logo-oficina-exemplo.png';
    if ($('marca-cor') && escolha.corPadrao) $('marca-cor').value = '#0f5c4a';
    texto('st-marca', 'Marca de exemplo salva neste navegador.');
    atualizarLinkGestao();
    return;
  }
  let logoPath = item.logo_path || null;
  if (escolha.removerLogo) {
    logoPath = '';
    if (item.logo_path) {
      await supabase.storage.from('gestao-logos').remove([item.logo_path]);
    }
  } else if (arquivo) {
    const slug = item.slug || M.slugLimpo(item.nome);
    const ext = arquivo.type === 'image/png' ? 'png' : arquivo.type === 'image/webp' ? 'webp' : 'jpg';
    logoPath = slug + '/logo.' + ext;
    const envio = await supabase.storage.from('gestao-logos').upload(logoPath, arquivo, { upsert: true, contentType: arquivo.type });
    if (envio.error) { texto('st-marca', 'O logo não foi enviado. Confira o tamanho e o tipo do arquivo.'); return; }
    if (item.logo_path && item.logo_path !== logoPath) {
      await supabase.storage.from('gestao-logos').remove([item.logo_path]);
    }
  }
  const r = await criarChamada(supabase)('painel_gravar_marca', {
    p_empresa: item.id,
    p_logo_path: escolha.removerLogo || arquivo ? logoPath : null,
    p_cor: escolha.corPadrao ? '' : cor
  });
  if (!r.ok) { texto('st-marca', 'A marca não foi salva agora.'); return; }
  texto('st-marca', escolha.removerLogo ? 'Logo removido.' : (escolha.corPadrao ? 'Cor padrão restaurada.' : 'Marca salva. A empresa contribui só o logo e a cor.'));
  await carregar(supabase);
}

function fraseFalhaPainel(tipo, sqlAusente, generica) {
  if (tipo === 'sql_ausente') return sqlAusente;
  if (tipo === 'gerente_varias_empresas') return 'Essa pessoa já gere outra empresa ativa. Suspenda ou arquive a outra antes.';
  if (tipo === 'empresa_arquivada') return 'Essa empresa está arquivada. Restaure antes de continuar.';
  if (tipo === 'empresa_ausente') return 'Empresa não encontrada. A lista atual continua igual.';
  if (tipo === 'pedido_indisponivel') return 'Esse pedido não está mais pendente. Atualize a lista.';
  if (tipo === 'convite_invalido') return 'Confira o e-mail do convite.';
  if (tipo === 'recusa' || tipo === 'sessao_expirada') return '';
  return generica;
}

function desenharEmpresas(supabase) {
  desenharMarca(supabase);
  const caixa = $('lista-empresas');
  caixa.replaceChildren();
  const lista = cacheListas.empresas.filter((item) => R.empresaAceita(item.nome) && item.status !== 'arquivada');
  const arquivadas = cacheListas.empresas.filter((item) => R.empresaAceita(item.nome) && item.status === 'arquivada');
  texto('n-empresas', String(lista.length));
  if (!lista.length) vazio(caixa, 'Nenhuma empresa nesta lista.');
  tabelaSimples($('tabela-empresas'), ['Empresa', 'Status', 'Gestor', 'Licença'], lista.map((item) => [item.nome || 'Sem nome', item.status || '', item.gerente_email || '', item.licenca_validade ? 'até ' + item.licenca_validade : 'sem licença']), 'Nenhuma empresa nesta lista. Cadastre o nome acima.', (indice) => {
    const item = lista[indice];
    return [
      botao('Editar', () => editarEmpresa(supabase, item)),
      botao('Arquivar', () => arquivarEmpresa(supabase, item))
    ];
  });
  desenharEmpresasArquivadas(supabase, arquivadas);
  lista.forEach((item) => {
    const bloco = cartao();
    const topo = document.createElement('div');
    topo.className = 'ux-linha';
    const nome = document.createElement('b');
    nome.textContent = item.nome || 'Sem nome';
    topo.appendChild(nome);
    topo.appendChild(selo(item.status));
    bloco.appendChild(topo);
    bloco.appendChild(linha([item.gerente_email, item.licenca_validade ? 'licença até ' + item.licenca_validade : 'sem licença']));
    const acoes = document.createElement('div');
    acoes.className = 'actions';
    acoes.appendChild(botao('Editar', () => editarEmpresa(supabase, item)));
    acoes.appendChild(botao('Arquivar', () => arquivarEmpresa(supabase, item)));
    const validade = document.createElement('input');
    validade.type = 'date';
    const rotulo = document.createElement('label');
    rotulo.textContent = 'Data da licença';
    rotulo.appendChild(validade);
    acoes.appendChild(rotulo);
    acoes.appendChild(botao('Marcar licença', () => {
      if (!validade.value) return avisar('Escolha a data da licença.');
      return agir(supabase, 'painel_licenciar_empresa', { p_empresa: item.id, p_validade: validade.value });
    }));
    acoes.appendChild(botao('Suspender', () => {
      if (!window.confirm('Suspender esta empresa?')) return;
      return agir(supabase, 'painel_situacao_empresa', { p_empresa: item.id, p_status: 'suspenso' });
    }));
    acoes.appendChild(botao('Revogar', () => {
      if (!window.confirm('Revogar esta empresa? Ela continua na lista, com o estado revogado. Isso não arquiva nem apaga os dados.')) return;
      return agir(supabase, 'painel_situacao_empresa', { p_empresa: item.id, p_status: 'revogado' });
    }));
    bloco.appendChild(acoes);
    caixa.appendChild(bloco);
  });
}

function desenharLicencas(supabase) {
  const caixa = $('lista-licencas');
  if (!caixa) return;
  caixa.replaceChildren();
  const pessoas = cacheListas.avulsos.map((item) => ({
    titulo: item.nome || item.email,
    status: item.licenca_status || (item.licenca_validade ? 'ativa' : (item.degustacao_fim ? 'degustação' : 'sem prazo')),
    detalhe: item.licenca_validade ? 'licença até ' + item.licenca_validade : (item.degustacao_fim ? 'degustação até ' + item.degustacao_fim : 'Sem prazo definido')
  }));
  const empresas = cacheListas.empresas.filter((item) => R.empresaAceita(item.nome) && item.status !== 'arquivada').map((item) => ({
    titulo: item.nome,
    status: item.licenca_status || (item.licenca_validade ? 'ativa' : 'sem prazo'),
    detalhe: item.licenca_validade ? 'licença até ' + item.licenca_validade : 'Sem prazo definido'
  }));
  const tudo = pessoas.concat(empresas);
  if (!tudo.length) vazio(caixa, 'Nenhuma licença para mostrar. Marque o prazo na pessoa ou na empresa.');
  tabelaSimples($('tabela-licencas'), ['Nome', 'Status', 'Prazo'], tudo.map((item) => [item.titulo || 'Sem nome', item.status || '', item.detalhe || '']), 'Nenhuma licença para mostrar. Marque o prazo na pessoa ou na empresa.');
  tudo.forEach((item) => {
    const bloco = cartao();
    const topo = document.createElement('div');
    topo.className = 'ux-linha';
    const nome = document.createElement('b');
    nome.textContent = item.titulo || 'Sem nome';
    topo.appendChild(nome);
    topo.appendChild(selo(item.status));
    bloco.appendChild(topo);
    bloco.appendChild(linha([item.detalhe]));
    caixa.appendChild(bloco);
  });
  void supabase;
}

function desenharPessoas() {
  const caixa = $('lista-pessoas');
  const q = ($('busca-pessoas') && $('busca-pessoas').value || '').trim().toLowerCase();
  caixa.replaceChildren();
  const lista = cacheListas.pessoas.filter((item) => {
    const visivel = R.pessoaVisivel(item);
    if (!q) return true;
    return (visivel.nome + ' ' + visivel.email).toLowerCase().indexOf(q) >= 0;
  });
  if (!lista.length) vazio(caixa, q ? 'Nenhuma pessoa com esse nome ou e-mail.' : 'Nenhuma pessoa cadastrada ainda.');
  lista.forEach((item) => {
    const visivel = R.pessoaVisivel(item);
    const bloco = cartao();
    const nome = document.createElement('b');
    nome.textContent = visivel.nome;
    const email = document.createElement('span');
    email.textContent = visivel.email;
    bloco.appendChild(nome);
    bloco.appendChild(document.createTextNode(' '));
    bloco.appendChild(email);
    bloco.appendChild(document.createTextNode(' '));
    bloco.appendChild(selo(visivel.ativa ? 'ativa' : 'inativa'));
    if (visivel.ultimo) bloco.appendChild(linha(['Último acesso ' + visivel.ultimo]));
    caixa.appendChild(bloco);
  });
}

function desenharAtivos(resultado) {
  const caixa = $('lista-usuarios-ativos');
  caixa.replaceChildren();
  if (!resultado.ok) {
    vazio(caixa, 'Não foi possível carregar os usuários ativos agora. Atualize o painel para tentar de novo.');
    return;
  }
  const lista = resultado.data || [];
  if (!lista.length) { vazio(caixa, 'Nenhum usuário ativo nos últimos 30 dias.'); return; }
  lista.forEach((item) => {
    const bloco = cartao();
    const email = document.createElement('b');
    email.style.overflowWrap = 'anywhere';
    email.textContent = item.email || 'Sem e-mail';
    bloco.appendChild(email);
    bloco.appendChild(linha(['E-mail: ' + (item.email || 'Sem e-mail'), 'Papel: ' + (item.papel || 'Usuário'), 'Empresa: ' + (item.empresa || 'Sem empresa')]));
    if (item.ultimo_acesso) {
      const data = new Date(item.ultimo_acesso);
      bloco.appendChild(linha(['Última atividade: ' + data.toLocaleString('pt-BR', { timeZone: 'America/Sao_Paulo', dateStyle: 'short', timeStyle: 'short' }) + ' (horário de Brasília)']));
    } else {
      bloco.appendChild(linha(['Última atividade: não informada']));
    }
    caixa.appendChild(bloco);
  });
}

function alternarAtivos() {
  const caixa = $('detalhes-usuarios-ativos');
  if (!caixa) return;
  const abrir = caixa.classList.contains('hidden');
  caixa.classList.toggle('hidden', !abrir);
  $('kpi-ativas').setAttribute('aria-expanded', abrir ? 'true' : 'false');
  if (abrir) caixa.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
}

function desenharEmpresasArquivadas(supabase, arquivadas) {
  const caixa = $('lista-empresas-arquivadas');
  if (!caixa) return;
  caixa.replaceChildren();
  if ($('empresas-arquivadas')) $('empresas-arquivadas').open = arquivadas.length > 0;
  if (!arquivadas.length) {
    vazio(caixa, 'Nenhuma empresa arquivada.');
    return;
  }
  arquivadas.forEach((item) => {
    const bloco = cartao();
    const nome = document.createElement('b');
    nome.textContent = item.nome || 'Sem nome';
    bloco.appendChild(nome);
    bloco.appendChild(selo('arquivada'));
    bloco.appendChild(linha([item.gerente_email || 'Sem gestor', item.status_antes_arquivo ? 'Volta como ' + item.status_antes_arquivo : 'Volta como ativo']));
    bloco.appendChild(botao('Restaurar', () => restaurarEmpresa(supabase, item)));
    caixa.appendChild(bloco);
  });
}

async function arquivarEmpresa(supabase, item) {
  if (!window.confirm('Arquivar a empresa ' + (item.nome || '') + '? Ela sai da lista principal e perde o acesso. Os dados ficam guardados e dá para restaurar depois. Isso é diferente de Revogar.')) return;
  if (!supabase) {
    item.status_antes_arquivo = item.status || 'ativo';
    item.status = 'arquivada';
    desenharEmpresas(null);
    return;
  }
  const feito = await criarChamada(supabase)('painel_arquivar_empresa', { p_empresa: item.id });
  if (!feito.ok) {
    const frase = fraseFalhaPainel(feito.tipo, 'O banco ainda não aceita arquivar empresa. A lista atual continua igual.', 'Não foi possível arquivar agora. A lista atual continua igual.');
    if (frase) return avisar(frase);
    return mostrar(feito.tipo);
  }
  avisar('Empresa arquivada. Os prestadores continuam ligados até saírem na aba Conta.');
  await carregar(supabase);
}

async function restaurarEmpresa(supabase, item) {
  const volta = item.status_antes_arquivo || 'ativo';
  if (!window.confirm('Restaurar a empresa ' + (item.nome || '') + '? Ela volta para a lista principal com o estado ' + volta + ', o mesmo de antes de arquivar.')) return;
  if (!supabase) {
    item.status = volta;
    item.status_antes_arquivo = '';
    desenharEmpresas(null);
    return;
  }
  const feito = await criarChamada(supabase)('painel_restaurar_empresa', { p_empresa: item.id });
  if (!feito.ok) {
    const frase = fraseFalhaPainel(feito.tipo, 'O banco ainda não aceita restaurar empresa.', 'Não foi possível restaurar agora. A empresa continua arquivada.');
    if (frase) return avisar(frase);
    return mostrar(feito.tipo);
  }
  await carregar(supabase);
}

async function editarEmpresa(supabase, item) {
  const nome = window.prompt('Nome da empresa', item.nome || '');
  if (nome == null) return;
  const email = window.prompt('E-mail do gestor. Se mudar, o gestor atual continua até o novo aceitar e você confirmar em Pedidos.', item.gerente_email || '');
  if (email == null) return;
  if (!String(nome).trim()) return avisar('Digite o nome da empresa.');
  if (!supabase) {
    item.nome = String(nome).trim();
    desenharEmpresas(null);
    avisar(String(email).trim().toLowerCase() !== String(item.gerente_email || '').toLowerCase()
      ? 'Exemplo local. O gestor atual continua até o novo aceitar e o Dono confirmar.'
      : 'Exemplo local. Nome atualizado.');
    return;
  }
  const feito = await criarChamada(supabase)('painel_editar_empresa', { p_empresa: item.id, p_nome: String(nome).trim(), p_email: String(email).trim() });
  if (!feito.ok) {
    const frase = fraseFalhaPainel(feito.tipo, 'O banco ainda não aceita editar empresa. Os dados atuais continuam iguais.', 'Não foi possível editar agora. Os dados atuais continuam iguais.');
    if (frase) return avisar(frase);
    return mostrar(feito.tipo);
  }
  if (feito.data && feito.data.convite_gestor) {
    avisar('Nome salvo. Convite criado para o novo gestor. O gestor atual continua com acesso até o novo aceitar e você confirmar em Pedidos.');
  } else {
    avisar('Nome da empresa salvo.');
  }
  await carregar(supabase);
}

async function editarConvite(supabase, item) {
  const email = window.prompt('E-mail do convite', item.email || '');
  if (email == null) return;
  if (!supabase) return;
  const feito = await criarChamada(supabase)('painel_editar_convite', { p_convite: item.id, p_email: String(email).trim() });
  if (!feito.ok) {
    const frase = fraseFalhaPainel(feito.tipo, 'O banco ainda não aceita editar convite. O convite atual continua igual.', 'Não foi possível editar o convite agora. O convite atual continua igual.');
    if (frase) return avisar(frase);
    return mostrar(feito.tipo);
  }
  await carregar(supabase);
}

async function cancelarConvitePainel(item) {
  const supabase = supabaseAtual;
  if (!supabase) return;
  const feito = await criarChamada(supabase)('painel_cancelar_convite', { p_convite: item.id });
  if (!feito.ok) {
    const frase = fraseFalhaPainel(feito.tipo, 'O banco ainda não aceita excluir convite. O convite atual continua igual.', 'Não foi possível excluir o convite agora. O convite atual continua igual.');
    if (frase) return avisar(frase);
    return mostrar(feito.tipo);
  }
  await carregar(supabase);
}
$('kpi-ativas').addEventListener('click', alternarAtivos);
$('kpi-ativas').addEventListener('keydown', (ev) => {
  if (ev.key === 'Enter' || ev.key === ' ') { ev.preventDefault(); alternarAtivos(); }
});

function botao(rotulo, aoClicar) {
  const el = document.createElement('button');
  el.type = 'button';
  el.className = 'btn ghost';
  el.textContent = rotulo;
  el.addEventListener('click', aoClicar);
  return el;
}

async function decidir(supabase, id, aprovar) {
  const chamar = criarChamada(supabase);
  const feito = await chamar('painel_decidir_pedido', { p_pedido: id, p_aprovar: aprovar });
  if (!feito.ok) {
    const frase = fraseFalhaPainel(feito.tipo, 'O banco ainda não aceita decidir este pedido.', 'Não foi possível decidir agora. O pedido continua pendente.');
    if (frase) return avisar(frase);
    return mostrar(feito.tipo);
  }
  await carregar(supabase);
}

async function agir(supabase, nome, args) {
  const chamar = criarChamada(supabase);
  const feito = await chamar(nome, args);
  if (!feito.ok) {
    const frase = fraseFalhaPainel(feito.tipo, 'O banco ainda não aceita esta ação.', 'Não foi possível concluir agora. Tente de novo.');
    if (frase) return avisar(frase);
    return mostrar(feito.tipo);
  }
  await carregar(supabase);
}

async function sair() {
  const supabase = supabaseAtual || cliente();
  try { if (supabase) await supabase.auth.signOut(); }
  catch (_) { /* a página recarrega mesmo assim */ }
  window.location.reload();
}

async function entrarDeNovo() {
  const supabase = supabaseAtual || cliente();
  if (!supabase) return;
  try { await supabase.auth.signOut({ scope: 'local' }); }
  catch (_) { /* segue para o Google com a sessão local descartada */ }
  const r = await L.iniciarGoogleProducao(supabase, window.location, (url) => { window.location.assign(url); });
  if (!r.ok) texto('st-expirada-extra', 'O Google desta página ainda depende do endereço de retorno autorizado no projeto.');
}

function demoPainel() {
  const host = window.location.hostname;
  if (host !== '127.0.0.1' && host !== 'localhost') return false;
  return new URLSearchParams(window.location.search).get('demo') === '1';
}

function abrirDemoPainel() {
  mostrar('dono');
  texto('chip-conta', 'Dono');
  texto('n-ativas', '12');
  texto('n-vencem', '2');
  texto('n-empresas', '2');
  texto('n-alertas', '4');
  const aviso = $('st-demo-painel');
  if (aviso) aviso.classList.remove('hidden');
  cacheListas.empresas = [
    { id: 'emp-demo', nome: 'Oficina Exemplo', slug: 'oficina-exemplo', cor: '#1d4e89', logo_path: 'oficina-exemplo/logo.png', status: 'ativo', gerente_email: 'gestor@example.invalid', licenca_validade: '2027-03-31' },
    { id: 'emp-demo-2', nome: 'Vidro Norte', slug: 'vidro-norte', status: 'ativo', gerente_email: 'norte@example.invalid', licenca_validade: '' }
  ];
  cacheListas.avulsos = [{ nome: 'Ana Souza', email: 'ana@example.invalid', licenca_status: 'ativa', licenca_validade: '2027-01-15' }];
  desenharEmpresas(null);
  desenharLicencas(null);
  desenharAtivos({ ok: true, data: [
    { email: 'dono@example.invalid', papel: 'Dono', empresa: 'Sem empresa', ultimo_acesso: '2027-01-02T12:00:00Z' },
    { email: 'gestor@example.invalid', papel: 'Gestor', empresa: 'Oficina Exemplo', ultimo_acesso: '2027-01-01T18:00:00Z' }
  ] });
  desenharConviteGestor([{ email: 'gestor@example.invalid', tipo: 'gerente', status: 'rascunho', codigo: 'exemplo26' }]);
  cacheListas.convites = [{ id: 'conv-demo', email: 'gestor@example.invalid', tipo: 'gerente', status: 'rascunho', codigo: 'exemplo26' }];
  tabelaSimples($('tabela-convites'), ['E-mail', 'Tipo', 'Status'], [['gestor@example.invalid', 'gerente', 'rascunho']], 'Nenhum convite ainda. Crie um convite e envie você mesmo.', () => [
    botao('Copiar código do convite', () => avisar('Código do convite copiado. Não é o código de acesso de 6 números.')),
    botao('Gerar código de acesso', () => gerarCodigoPainel({ email: 'gestor@example.invalid' })),
    botao('Editar', () => avisar('Exemplo local.')),
    botao('Excluir', () => avisar('Exemplo local.'))
  ]);
  const caixaConvitesDemo = $('lista-convites');
  if (caixaConvitesDemo) {
    caixaConvitesDemo.replaceChildren();
    const bloco = cartao();
    const nome = document.createElement('b');
    nome.textContent = 'gestor@example.invalid';
    bloco.appendChild(nome);
    bloco.appendChild(selo('rascunho'));
    bloco.appendChild(botao('Copiar código do convite', () => avisar('Código do convite copiado. Não é o código de acesso de 6 números.')));
    bloco.appendChild(botao('Gerar código de acesso', () => gerarCodigoPainel({ email: 'gestor@example.invalid' })));
    bloco.appendChild(botao('Editar', () => avisar('Exemplo local.')));
    bloco.appendChild(botao('Excluir', () => avisar('Exemplo local.')));
    caixaConvitesDemo.appendChild(bloco);
  }
}

function mostrarCarga(ligada) {
  const el = $('st-carregando');
  if (el) el.hidden = !ligada;
}

async function iniciar() {
  const aviso = L.erroVisivelNaUrl(window.location.href);
  if (aviso) texto('st-entrada', aviso);
  if ($('btn-demo-painel')) $('btn-demo-painel').addEventListener('click', abrirDemoPainel);
  if (demoPainel()) { abrirDemoPainel(); return; }
  mostrarCarga(true);
  const supabase = cliente();
  supabaseAtual = supabase;
  if (!supabase) {
    mostrarCarga(false);
    texto('st-entrada', 'Não foi possível abrir o painel agora.');
    mostrar('entrada');
    return;
  }
  let sess;
  try { sess = await supabase.auth.getSession(); }
  catch (_) { mostrarCarga(false); mostrar('erro_temporario'); return; }
  const usuario = sess.data && sess.data.session && sess.data.session.user;
  if (!usuario) {
    mostrarCarga(false);
    mostrar('entrada');
    return;
  }
  await abrirComoDono(supabase);
  mostrarCarga(false);
}

async function abrirComoDono(supabase) {
  const euR = await criarChamada(supabase)('painel_eu');
  if (!euR.ok) return mostrar(euR.tipo);
  if (!euR.data || euR.data.dono !== true) return mostrar('recusa');
  mostrar('dono');
  await carregar(supabase);
}

document.querySelectorAll('[data-tela]').forEach((botaoTela) => {
  botaoTela.addEventListener('click', () => {
    telaAtual = botaoTela.getAttribute('data-tela');
    if (supabaseAtual || demoPainel()) aplicarVista({ sessao: true, dono: true });
  });
});
$('form-convite').addEventListener('submit', async (ev) => {
  ev.preventDefault();
  const supabase = supabaseAtual;
  if (!supabase) return;
  const criado = await criarChamada(supabase)('painel_criar_convite', {
    p_email: $('conv-email').value,
    p_tipo: $('conv-tipo').value,
    p_empresa: null
  });
  if (!criado.ok) {
    const frase = fraseFalhaPainel(criado.tipo, 'O banco ainda não aceita criar este convite.', 'Não foi possível criar o convite agora.');
    if (frase) return avisar(frase);
    return mostrar(criado.tipo);
  }
  texto('st-convite', 'Convite criado. Se precisar, use Copiar código do convite na lista. Não é o código de acesso de 6 números. Nenhum e-mail foi enviado.');
  await carregar(supabase);
});
if ($('form-gestor')) $('form-gestor').addEventListener('submit', async (ev) => {
  ev.preventDefault();
  if (demoPainel()) {
    texto('st-gestor', 'Exemplo local. Convite enviado para o gestor.');
    return;
  }
  const supabase = supabaseAtual;
  if (!supabase) return;
  const nome = ($('gestor-empresa-nome') && $('gestor-empresa-nome').value || '').trim();
  const email = ($('gestor-email') && $('gestor-email').value || '').trim();
  if (!nome) { texto('st-gestor', 'Digite o nome da empresa.'); return; }
  if (!email) { texto('st-gestor', 'Digite o e-mail do gestor.'); return; }
  if (!R.empresaAceita(nome)) { texto('st-gestor', 'INOVA Blindagem fica só nos testes e não entra nesta lista.'); return; }
  const existente = empresaPeloNome(nome);
  let criado;
  if (existente) {
    criado = await criarChamada(supabase)('painel_criar_convite', {
      p_email: email,
      p_tipo: 'gerente',
      p_empresa: existente.id
    });
  } else {
    criado = await criarChamada(supabase)('painel_criar_empresa', { p_nome: nome, p_email: email });
  }
  if (!criado.ok) {
    const frase = fraseFalhaPainel(criado.tipo, 'O banco ainda não aceita criar este convite.', 'Não foi possível criar o convite agora.');
    if (frase) {
      texto('st-gestor', frase);
      return avisar(frase);
    }
    return mostrar(criado.tipo);
  }
  texto('st-gestor', 'Convite criado. O gestor entra na Gestão com Google usando ' + email + ' e toca em Aceitar. Depois, confirme em Pedidos. Nenhum e-mail foi enviado, então avise o gestor.');
  await carregar(supabase);
});
$('form-empresa').addEventListener('submit', async (ev) => {
  ev.preventDefault();
  const supabase = supabaseAtual;
  if (!supabase) return;
  if (!R.empresaAceita($('emp-nome').value)) {
    texto('st-empresa', 'INOVA Blindagem fica só nos testes e não entra nesta lista.');
    return;
  }
  const criado = await criarChamada(supabase)('painel_criar_empresa', {
    p_nome: $('emp-nome').value,
    p_email: $('emp-email').value
  });
  if (!criado.ok) {
    const frase = fraseFalhaPainel(criado.tipo, 'O banco ainda não aceita criar esta empresa.', 'Não foi possível criar a empresa agora.');
    if (frase) {
      texto('st-empresa', frase);
      return avisar(frase);
    }
    return mostrar(criado.tipo);
  }
  texto('st-empresa', 'Empresa criada. O gestor entra na Gestão com Google usando ' + $('emp-email').value.trim() + ' e toca em Aceitar. Depois, confirme em Pedidos.');
  await carregar(supabase);
});
$('btn-sair').addEventListener('click', sair);
$('btn-sair-topo').addEventListener('click', sair);
$('btn-atualizar').addEventListener('click', async () => {
  if (!supabaseAtual) return;
  avisar('Atualizando.');
  await carregar(supabaseAtual);
  avisar('Painel atualizado.');
});
setInterval(() => {
  if (document.hidden || !supabaseAtual || telaAtual !== 'pedidos') return;
  carregar(supabaseAtual);
}, 30000);
document.addEventListener('visibilitychange', () => {
  if (!document.hidden && supabaseAtual && telaAtual === 'pedidos') carregar(supabaseAtual);
});
$('busca-pessoas').addEventListener('input', desenharPessoas);
$('form-entrar').addEventListener('submit', async (ev) => {
  ev.preventDefault();
  const supabase = cliente();
  if (!supabase) return;
  const r = await S.entrar(supabase, $('acesso-email').value, $('acesso-senha').value);
  $('acesso-senha').value = '';
  texto('st-login', r.mensagem);
  if (!(r.ok && r.motivo === 'entrou')) return;
  supabaseAtual = supabase;
  await abrirComoDono(supabase);
});
$('btn-sair-recusa').addEventListener('click', sair);
$('btn-sair-expirada').addEventListener('click', sair);
$('btn-entrar-de-novo').addEventListener('click', entrarDeNovo);
$('btn-tentar').addEventListener('click', () => iniciar());
$('btn-google').addEventListener('click', async () => {
  const supabase = cliente();
  if (!supabase) return;
  const r = await L.iniciarGoogleProducao(supabase, window.location, (url) => { window.location.assign(url); });
  if (!r.ok) texto('st-entrada', 'O Google desta página ainda depende do endereço de retorno autorizado no projeto.');
});

iniciar();
