import { createClient } from '@supabase/supabase-js';
import { FOLHA_ZERO_TESTE } from './acesso-teste-config.js';
import './login-google.js';
import './acesso-senha.js';
import './acesso-codigo.js';
import './gestao-marca.js';
import './gestao-producao-logica.js';
import './gestao-tela.js';

const G = globalThis.FolhaLoginGoogle;
const S = globalThis.FolhaAcessoSenha;
const C = globalThis.FolhaAcessoCodigo;
const M = globalThis.FolhaGestaoMarca;
const T = globalThis.FolhaGestaoTela;
const $ = (id) => document.getElementById(id);
const CHAVE_APARELHO = 'folhazero_teste_dispositivo';

let supabaseAtual = null;
let estado = { sessao: false, situacao: '', papel: 'nenhum', demonstracao: false, sqlAusente: false, dono: false, emailDono: '' };
const slaManual = {};
let telaAtual = 'inicio';
let dados = null;
let filtro = { equipe: '', prestador: '', setor: '', situacao: '', busca: '' };
let equipeAberta = '';
let osAberta = '';
let toastTimer = 0;
let conviteGestor = null;
let esperaGestor = 0;
let conferindo = false;
let aceitandoGestor = false;
let atualizadoEm = 0;
let refreshTimer = 0;
let atualizando = false;
let ordemOs = { chave: 'recente', dir: -1 };
let marcaAtual = M.GENERICA;
let codigoGerado = '';
let periodoEscolhido = 'recente';
let equipeConviteTocada = false;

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

function limpar(id) {
  const el = $(id);
  if (el) el.replaceChildren();
  return el;
}

function paragrafo(textoLinha) {
  const p = document.createElement('p');
  p.className = 'hint';
  p.textContent = textoLinha;
  return p;
}

function botao(rotulo, aoClicar) {
  const el = document.createElement('button');
  el.type = 'button';
  el.className = 'btn ghost';
  el.textContent = rotulo;
  el.addEventListener('click', aoClicar);
  return el;
}

function aparelhoLocal() {
  let id = '';
  try { id = localStorage.getItem(CHAVE_APARELHO) || ''; } catch (_) { id = ''; }
  if (id.length >= 8) return id;
  id = 'ap' + Math.random().toString(36).slice(2) + Date.now().toString(36);
  try { localStorage.setItem(CHAVE_APARELHO, id); } catch (_) {}
  return id;
}

function periodoAtual() {
  const d = new Date();
  const p = (n) => String(n).padStart(2, '0');
  return {
    inicio: '2000-01-01',
    fim: '2100-12-31',
    periodo: periodoEscolhido,
    agora: d.getFullYear() + '-' + p(d.getMonth() + 1) + '-' + p(d.getDate()) + 'T' + p(d.getHours()) + ':' + p(d.getMinutes())
  };
}

function textoAtualizado() {
  if (!atualizadoEm) return '';
  const d = new Date(atualizadoEm);
  const p = (n) => String(n).padStart(2, '0');
  return 'Atualizado às ' + p(d.getHours()) + ':' + p(d.getMinutes());
}

function campoFocado() {
  const a = document.activeElement;
  return !!(a && /^(INPUT|TEXTAREA|SELECT)$/.test(a.tagName));
}

function guardarCampos() {
  return {
    equipeNome: $('equipe-nome') ? $('equipe-nome').value : '',
    convEmail: $('conv-email') ? $('conv-email').value : '',
    convEquipe: $('conv-equipe') ? $('conv-equipe').value : '',
    busca: $('busca-carro') ? $('busca-carro').value : '',
    sla: {}
  };
}

function restaurarCampos(salvo) {
  if (!salvo) return;
  if ($('equipe-nome') && salvo.equipeNome) $('equipe-nome').value = salvo.equipeNome;
  if ($('conv-email') && salvo.convEmail) $('conv-email').value = salvo.convEmail;
  if ($('busca-carro') && salvo.busca) $('busca-carro').value = salvo.busca;
  if ($('conv-equipe') && salvo.convEquipe != null) $('conv-equipe').value = salvo.convEquipe;
}

async function renovar(supabase) {
  try {
    const renovada = await supabase.auth.refreshSession();
    return !!(renovada && !renovada.error && renovada.data && renovada.data.session);
  } catch (_) { return false; }
}

function criarChamada(supabase) {
  let renovou = false;
  return async function chamar(nome, args) {
    try {
      const { data, error } = await supabase.rpc(nome, args || {});
      if (error) throw error;
      return { ok: true, data: data };
    } catch (erro) {
      const tipo = T.classificarFalha(erro);
      if (tipo === 'sessao_expirada' && !renovou) {
        renovou = true;
        if (await renovar(supabase)) return chamar(nome, args);
      }
      return { ok: false, tipo: tipo };
    }
  };
}

function desenhar() {
  const v = T.vista(estado);
  $('tela-entrada').classList.toggle('hidden', !v.entrada);
  $('st-expirada').classList.toggle('hidden', !v.expirada);
  $('st-temporario').classList.toggle('hidden', !v.temporario);
  $('st-sql').classList.toggle('hidden', !v.sqlAusente);
  $('painel').classList.toggle('hidden', !v.painel);
  $('nav-gerente').classList.toggle('hidden', !v.gerente);
  $('painel').classList.toggle('com-menu', !!v.gerente);
  $('st-exemplo').classList.toggle('hidden', !v.demonstracao);
  $('tela-prestador').classList.toggle('hidden', !v.prestador);
  if ($('tela-dono')) $('tela-dono').classList.toggle('hidden', !v.dono);
  T.TELAS_GERENTE.forEach((nome) => {
    const bloco = $('tela-' + nome);
    if (bloco) bloco.classList.toggle('hidden', !v.gerente || telaAtual !== nome);
  });
  document.querySelectorAll('#nav-gerente [data-tela]').forEach((el) => {
    el.classList.toggle('primary', el.getAttribute('data-tela') === telaAtual);
  });
  texto('chip-modo', estado.demonstracao ? 'Demonstração local' : 'Ao vivo');
  texto('chip-atualizado', v.gerente && !estado.demonstracao ? textoAtualizado() : '');
  texto('chip-papel', v.gerente ? 'Gestor' : (v.dono ? 'Dono' : (v.prestador ? 'Prestador' : '')));
  if (v.gerente && dados) pintarGerente();
  if (v.prestador) pintarPrestador();
}

function avisar(msg) {
  const el = $('ux-toast');
  if (!el) return;
  el.textContent = msg;
  el.classList.remove('hidden');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.classList.add('hidden'), 5000);
}

function pintarGerente() {
  const geral = T.montarPainel(dados, {});
  const painel = T.montarPainel(dados, filtro);
  texto('st-empresa', (estado.demonstracao ? T.ROTULO_EXEMPLO + ' ' : '') + (dados.empresaNome || 'Sua empresa'));
  montarChips('chips-periodo', [
    { valor: 'recente', rotulo: 'Em andamento e 90 dias', ativo: periodoEscolhido === 'recente', aoClicar: () => { periodoEscolhido = 'recente'; if (dados) dados.periodo = periodoEscolhido; desenhar(); } },
    { valor: 'mes', rotulo: 'Este mês', ativo: periodoEscolhido === 'mes', aoClicar: () => { periodoEscolhido = 'mes'; if (dados) dados.periodo = periodoEscolhido; desenhar(); } },
    { valor: 'tudo', rotulo: 'Tudo', ativo: periodoEscolhido === 'tudo', aoClicar: () => { periodoEscolhido = 'tudo'; if (dados) dados.periodo = periodoEscolhido; desenhar(); } }
  ]);
  texto('n-ativos', geral.ativos);
  texto('n-pausados', geral.pausados);
  texto('n-concluidos', geral.concluidos);
  texto('n-hoje', geral.finalizadosHoje);
  texto('n-fora', geral.foraSla);
  texto('n-dentro', geral.dentro);
  texto('n-perto', geral.perto);
  texto('n-media', geral.mediaGeral);
  const andamento = limpar('lista-andamento');
  if (andamento) {
    const abertos = geral.emAndamento || [];
    if (!abertos.length) andamento.appendChild(paragrafo('Nenhum carro em andamento agora.'));
    abertos.forEach((carro) => {
      const bloco = document.createElement('article');
      bloco.className = 'ux-item';
      const titulo = document.createElement('b');
      titulo.textContent = (carro.os || 'Sem OS') + ' · ' + (carro.veiculo || 'Veículo não informado');
      bloco.appendChild(titulo);
      bloco.appendChild(paragrafo((carro.setor || '') + ' · ' + (carro.situacao || '') + ' · ' + (carro.prestadorNome || 'Sem nome')));
      bloco.addEventListener('click', () => {
        osAberta = carro.os || '';
        filtro.busca = carro.os || '';
        if ($('busca-carro')) $('busca-carro').value = filtro.busca;
        telaAtual = 'setores';
        desenhar();
      });
      andamento.appendChild(bloco);
    });
  }
  const setoresInicio = limpar('lista-setores-inicio');
  if (setoresInicio) {
    geral.porSetor.filter((item) => item.setor !== 'Outros' || item.andamento || item.finalizados).forEach((item) => {
      const botaoSetor = document.createElement('button');
      botaoSetor.type = 'button';
      if (item.atrasado) botaoSetor.className = 'alerta';
      const nome = document.createElement('span');
      nome.textContent = item.setor;
      const extra = document.createElement('small');
      const pessoas = (geral.pessoasPorSetor && geral.pessoasPorSetor[item.setor]) || [];
      extra.textContent = item.andamento + ' agora' + (pessoas.length ? '. ' + pessoas.join(', ') : '. Ninguém neste setor');
      botaoSetor.appendChild(nome);
      botaoSetor.appendChild(extra);
      botaoSetor.addEventListener('click', () => {
        filtro.setor = item.setor;
        telaAtual = 'setores';
        desenhar();
      });
      setoresInicio.appendChild(botaoSetor);
    });
  }
  const gargalos = limpar('lista-gargalos');
  gargalos.appendChild(paragrafo(geral.gargaloDia
    ? 'O setor mais parado agora é ' + geral.gargaloDia + '.'
    : 'Nenhum setor parado agora.'));
  preencherFiltros();
  desenharChips();
  const setores = limpar('lista-setores');
  painel.porSetor.forEach((item) => {
    const botaoSetor = document.createElement('button');
    botaoSetor.type = 'button';
    if (item.atrasado || filtro.setor === item.setor) botaoSetor.className = 'alerta';
    const nome = document.createElement('span');
    nome.textContent = item.setor;
    const extra = document.createElement('small');
    extra.textContent = item.andamento + ' ativos · ' + item.finalizados + ' concluídos · SLA ' + item.atrasado;
    botaoSetor.appendChild(nome);
    botaoSetor.appendChild(extra);
    botaoSetor.addEventListener('click', () => {
      filtro.setor = filtro.setor === item.setor ? '' : item.setor;
      desenhar();
    });
    setores.appendChild(botaoSetor);
  });
  const carros = limpar('lista-carros');
  const vazioOs = filtro.setor || filtro.busca || filtro.equipe || filtro.prestador || filtro.situacao ? 'Nenhum carro com esses filtros. Limpe a busca ou toque de novo no setor.' : 'Nenhum carro agora. Quando um prestador lançar, ele aparece aqui.';
  const osOrdenadas = (painel.os || []).slice().sort((a, b) => String(b.recencia || '').localeCompare(String(a.recencia || '')));
  if (!osOrdenadas.length) carros.appendChild(paragrafo(vazioOs));
  osOrdenadas.forEach((card) => carros.appendChild(cartaoOs(card)));
  desenharTabelaOs(osOrdenadas, vazioOs);
  desenharEquipesInicio(geral);
  const pausas = limpar('lista-pausas');
  desenharTabelaPausas(pausas, painel.pausas);
  const fora = limpar('lista-fora');
  desenharTabelaFora(fora, painel.fora);
  const sla = limpar('lista-sla');
  if (!(campoFocado() && sla && sla.contains(document.activeElement))) {
    geral.sla.forEach((item) => sla.appendChild(blocoSla(item)));
  }
  desenharQuadrosEquipe(painel);
  const convites = limpar('lista-convites');
  const painelConvites = painel.convites || [];
  if (dados.listasIndisponiveis) convites.appendChild(paragrafo('Não foi possível carregar os convites agora. Atualize a página para tentar de novo.'));
  else if (!painelConvites.length) convites.appendChild(paragrafo('Nenhum convite pendente. Convide o prestador pelo e-mail da conta dele.'));
  painelConvites.forEach((convite) => {
    const bloco = document.createElement('div');
    bloco.className = 'ux-item';
    const equipeConvite = (dados.equipes || []).find((item) => item.id === convite.equipe_id);
    const situacao = convite.status === 'rascunho' ? 'Aguardando aceite do prestador' : convite.status;
    bloco.appendChild(paragrafo([convite.email, equipeConvite ? equipeConvite.nome : '', situacao].filter(Boolean).join(' · ')));
    if (convite.status === 'rascunho' && convite.codigo) {
      bloco.appendChild(botao('Copiar código do convite', async () => {
        try { await navigator.clipboard.writeText(convite.codigo); texto('st-convite', 'Código do convite copiado. O prestador usa este código em Mais opções, na aba Conta. Não é o código de acesso de 6 números.'); }
        catch (_) { texto('st-convite', 'Código do convite: ' + convite.codigo); }
      }));
    }
    if (convite.status === 'rascunho') {
      bloco.appendChild(botao('Gerar código de acesso', () => gerarCodigoPrestador(convite.email)));
      bloco.appendChild(botao('Cancelar', () => {
        if (!window.confirm('Cancelar este convite?')) return;
        cancelarConvite(convite);
      }));
    }
    convites.appendChild(bloco);
  });
  const vinculos = limpar('lista-vinculos');
  (painel.vinculos || []).forEach((vinculo) => {
    const bloco = document.createElement('div');
    bloco.className = 'ux-linha';
    const nome = document.createElement('b');
    nome.textContent = T.nomePrestador(vinculo) + ' · ' + (vinculo.email || '');
    bloco.appendChild(nome);
    bloco.appendChild(selo(vinculo.status || 'sem status'));
    vinculos.appendChild(bloco);
  });
  const selectEquipe = $('conv-equipe');
  if (selectEquipe) {
    const atual = selectEquipe.value;
    const ativas = (dados.equipes || []).filter((equipe) => equipe.status === 'ativa');
    selectEquipe.replaceChildren();
    const vazio = document.createElement('option');
    vazio.value = '';
    vazio.textContent = 'Sem equipe';
    selectEquipe.appendChild(vazio);
    ativas.forEach((equipe) => {
      const opcao = document.createElement('option');
      opcao.value = equipe.id;
      opcao.textContent = equipe.nome;
      selectEquipe.appendChild(opcao);
    });
    if (equipeConviteTocada && [...selectEquipe.options].some((opcao) => opcao.value === atual)) selectEquipe.value = atual;
    else if (!equipeConviteTocada && ativas.length) selectEquipe.value = ativas[0].id;
    else selectEquipe.value = '';
  }
}

function preencherFiltros() {
  const equipe = $('filtro-equipe');
  const prestador = $('filtro-prestador');
  if (equipe) {
    while (equipe.options.length > 1) equipe.remove(1);
    (dados.equipes || []).forEach((item) => {
      const opcao = document.createElement('option');
      opcao.value = item.id;
      opcao.textContent = item.nome;
      equipe.appendChild(opcao);
    });
    equipe.value = filtro.equipe || '';
  }
  if (prestador && prestador.options.length <= 1) {
    (dados.vinculos || []).forEach((item) => {
      const opcao = document.createElement('option');
      opcao.value = item.email;
      opcao.textContent = T.nomePrestador(item) + ' ' + item.email;
      prestador.appendChild(opcao);
    });
  }
}

function desenharChips() {
  const situacoes = [''].concat((dados.carros || []).map((carro) => carro.situacao).filter(Boolean));
  const unicas = situacoes.filter((item, i) => situacoes.indexOf(item) === i);
  montarChips('chips-situacao', unicas.map((item) => ({
    valor: item,
    rotulo: item || 'Todas as situações',
    ativo: filtro.situacao === item,
    aoClicar: () => { filtro.situacao = item; desenhar(); }
  })));
  montarChips('chips-equipe', [{
    valor: '', rotulo: 'Todas as equipes', ativo: !filtro.equipe,
    aoClicar: () => { filtro.equipe = ''; if ($('filtro-equipe')) $('filtro-equipe').value = ''; desenhar(); }
  }].concat((dados.equipes || []).map((item) => ({
    valor: item.id,
    rotulo: item.nome,
    ativo: filtro.equipe === item.id,
    aoClicar: () => { filtro.equipe = item.id; if ($('filtro-equipe')) $('filtro-equipe').value = item.id; desenhar(); }
  }))));
  montarChips('chips-prestador', [{
    valor: '', rotulo: 'Todos os prestadores', ativo: !filtro.prestador,
    aoClicar: () => { filtro.prestador = ''; if ($('filtro-prestador')) $('filtro-prestador').value = ''; desenhar(); }
  }].concat((dados.vinculos || []).map((item) => ({
    valor: item.email,
    rotulo: T.nomePrestador(item),
    ativo: filtro.prestador === item.email,
    aoClicar: () => { filtro.prestador = item.email; if ($('filtro-prestador')) $('filtro-prestador').value = item.email; desenhar(); }
  }))));
}

function montarChips(id, itens) {
  const caixa = $(id);
  if (!caixa) return;
  caixa.replaceChildren();
  itens.forEach((item) => {
    const el = document.createElement('button');
    el.type = 'button';
    if (item.ativo) el.className = 'ativo';
    el.textContent = item.rotulo;
    el.addEventListener('click', item.aoClicar);
    caixa.appendChild(el);
  });
}

function desenharEquipesInicio(geral) {
  const caixa = limpar('lista-equipes-inicio');
  if (!caixa) return;
  (geral.equipesResumo || []).forEach((equipe) => {
    const botaoEquipe = document.createElement('button');
    botaoEquipe.type = 'button';
    if (equipeAberta === equipe.id) botaoEquipe.className = 'alerta';
    const nome = document.createElement('span');
    nome.textContent = equipe.nome;
    const extra = document.createElement('small');
    extra.textContent = equipe.andamento + ' ativos · ' + equipe.concluidos + ' concluídos · fora ' + equipe.foraSla;
    botaoEquipe.appendChild(nome);
    botaoEquipe.appendChild(extra);
    botaoEquipe.addEventListener('click', () => {
      equipeAberta = equipeAberta === equipe.id ? '' : equipe.id;
      filtro.equipe = equipeAberta;
      if ($('filtro-equipe')) $('filtro-equipe').value = equipeAberta;
      desenhar();
    });
    caixa.appendChild(botaoEquipe);
  });
  const detalhe = limpar('detalhe-equipe');
  if (!detalhe) return;
  const escolhida = (geral.equipesResumo || []).find((equipe) => equipe.id === equipeAberta);
  if (!escolhida) {
    detalhe.appendChild(paragrafo('Nenhuma equipe aberta. Os números acima juntam todas as equipes, setores e etapas.'));
    return;
  }
  const titulo = document.createElement('h3');
  titulo.textContent = escolhida.nome;
  detalhe.appendChild(titulo);
  if (!escolhida.prestadores.length) detalhe.appendChild(paragrafo('Esta equipe ainda não tem prestador vinculado.'));
  escolhida.prestadores.forEach((pessoa) => {
    const bloco = document.createElement('article');
    bloco.className = 'ux-item';
    const nome = document.createElement('b');
    nome.textContent = pessoa.nome + ' · ' + pessoa.email;
    bloco.appendChild(nome);
    if (!pessoa.etapas.length) bloco.appendChild(paragrafo('Nenhum carro desta pessoa nesta equipe.'));
    pessoa.etapas.forEach((etapa) => bloco.appendChild(linhaEtapa(etapa)));
    detalhe.appendChild(bloco);
  });
  detalhe.appendChild(botao('Ver esta equipe na produção', () => { telaAtual = 'setores'; desenhar(); }));
}

let slaAberto = '';

function blocoSla(item) {
  const bloco = document.createElement('article');
  bloco.className = 'ux-sla-card';
  const partes = GestoesLogica().partesPrazo(item.prazoHoras);
  const rotulo = document.createElement('h3');
  rotulo.textContent = item.setor;
  bloco.appendChild(rotulo);
  const origem = item.manual ? 'ajuste manual' : (item.usouMedia ? 'média dos últimos carros' : 'padrão de 8 horas');
  bloco.appendChild(paragrafo('Prazo em uso: ' + GestoesLogica().fmtDuracao(Math.round((item.referenciaHoras || 8) * 60)) + ' (' + origem + ').'));
  const nums = document.createElement('div');
  nums.className = 'ux-sla-nums';
  [['Dentro', item.dentro], ['Perto', item.perto], ['Fora', item.atrasado]].forEach((par) => {
    const seloNum = document.createElement('span');
    seloNum.textContent = par[0] + ' ' + par[1];
    nums.appendChild(seloNum);
  });
  bloco.appendChild(nums);
  const ajuste = document.createElement('details');
  ajuste.open = slaAberto === item.setor;
  ajuste.addEventListener('toggle', () => { if (ajuste.open) slaAberto = item.setor; else if (slaAberto === item.setor) slaAberto = ''; });
  const resumo = document.createElement('summary');
  resumo.textContent = 'Ajustar prazo de ' + item.setor;
  ajuste.appendChild(resumo);
  ajuste.appendChild(paragrafo('O prazo usa a média dos últimos carros finalizados. Sem carros, vale 8 horas. Salvar horas e minutos passa a valer no lugar da média.'
    + (item.mediaRealMin != null ? ' Média atual: ' + GestoesLogica().fmtDuracao(item.mediaRealMin) + ' com ' + (item.amostra || 0) + ' carro(s).' : '')));
  const campos = document.createElement('div');
  campos.className = 'ux-par';
  const horas = document.createElement('input');
  horas.type = 'number';
  horas.min = '0';
  horas.value = String(partes.horas);
  horas.setAttribute('aria-label', 'Horas de ' + item.setor);
  const minutos = document.createElement('input');
  minutos.type = 'number';
  minutos.min = '0';
  minutos.max = '59';
  minutos.value = String(partes.minutos);
  minutos.setAttribute('aria-label', 'Minutos de ' + item.setor);
  const lh = document.createElement('label');
  lh.appendChild(document.createTextNode('Horas'));
  lh.appendChild(horas);
  const lm = document.createElement('label');
  lm.appendChild(document.createTextNode('Minutos'));
  lm.appendChild(minutos);
  campos.appendChild(lh);
  campos.appendChild(lm);
  ajuste.appendChild(campos);
  const acoes = document.createElement('div');
  acoes.className = 'ux-acoes';
  if (item.mediaRealMin != null) {
    acoes.appendChild(botao('Usar a média', () => {
      const mediaPartes = GestoesLogica().partesPrazo(item.mediaRealMin / 60);
      horas.value = String(mediaPartes.horas);
      minutos.value = String(mediaPartes.minutos);
    }));
  }
  acoes.appendChild(botao('Salvar ' + item.setor, () => salvarSla(item.setor, horas.value, minutos.value)));
  ajuste.appendChild(acoes);
  bloco.appendChild(ajuste);
  return bloco;
}

function tabelaSimples(colunas, linhas, aoClicar) {
  const wrap = document.createElement('div');
  wrap.className = 'ux-tabela-wrap';
  const tabela = document.createElement('table');
  tabela.className = 'ux-tabela';
  const cab = document.createElement('thead');
  const trh = document.createElement('tr');
  colunas.forEach((nome) => {
    const th = document.createElement('th');
    th.textContent = nome;
    trh.appendChild(th);
  });
  cab.appendChild(trh);
  tabela.appendChild(cab);
  const corpo = document.createElement('tbody');
  linhas.forEach((item) => {
    const tr = document.createElement('tr');
    item.valores.forEach((valor) => {
      const td = document.createElement('td');
      td.textContent = valor == null ? '' : String(valor);
      tr.appendChild(td);
    });
    if (aoClicar) tr.addEventListener('click', () => aoClicar(item));
    corpo.appendChild(tr);
  });
  tabela.appendChild(corpo);
  wrap.appendChild(tabela);
  return wrap;
}

function desenharTabelaPausas(caixa, pausas) {
  if (!caixa) return;
  const linhas = (pausas || []).filter((item) => item.qtd || item.fimExp).map((item) => ({
    valores: [item.motivo, item.qtd || 0, item.min || 0, (item.porcentagem || 0) + '%', item.fimExp ? 'Fora do tempo útil' : 'Entra no tempo útil']
  }));
  if (!linhas.length) {
    caixa.appendChild(paragrafo('Nenhuma pausa neste recorte.'));
    return;
  }
  caixa.appendChild(tabelaSimples(['Motivo', 'Vezes', 'Minutos', '% do tempo', 'Tempo útil'], linhas));
  const cartoes = document.createElement('div');
  cartoes.className = 'ux-cartoes-tabela';
  (pausas || []).filter((item) => item.qtd || item.fimExp).forEach((item) => {
    const bloco = document.createElement('article');
    bloco.className = 'ux-item';
    const titulo = document.createElement('b');
    titulo.textContent = item.motivo;
    bloco.appendChild(titulo);
    bloco.appendChild(paragrafo((item.qtd || 0) + ' vezes · ' + (item.min || 0) + ' min · ' + (item.porcentagem || 0) + '% do tempo'));
    bloco.appendChild(paragrafo(item.fimExp ? 'Fora do tempo útil' : 'Entra no tempo útil'));
    cartoes.appendChild(bloco);
  });
  caixa.appendChild(cartoes);
}

function desenharTabelaFora(caixa, lista) {
  if (!caixa) return;
  if (!(lista || []).length) {
    caixa.appendChild(paragrafo('Nenhum carro fora do SLA neste recorte.'));
    return;
  }
  caixa.appendChild(tabelaSimples(
    ['OS', 'Veículo', 'Setor', 'Prestador', 'Real vs esperado', 'Atraso'],
    lista.map((carro) => ({
      os: carro.os,
      valores: [
        carro.os || 'Sem OS',
        carro.veiculo || '',
        carro.setor || '',
        carro.prestadorNome || 'Sem nome',
        carro.tempo || '',
        carro.atrasoMin ? GestoesLogica().fmtDuracao(carro.atrasoMin) : ''
      ]
    })),
    (item) => {
      osAberta = item.os || '';
      filtro.busca = item.os || '';
      if ($('busca-carro')) $('busca-carro').value = filtro.busca;
      telaAtual = 'setores';
      desenhar();
    }
  ));
  const cartoes = document.createElement('div');
  cartoes.className = 'ux-cartoes-tabela';
  lista.forEach((carro) => {
    const bloco = document.createElement('article');
    bloco.className = 'ux-item';
    const titulo = document.createElement('b');
    titulo.textContent = (carro.os || 'Sem OS') + ' · ' + (carro.veiculo || '');
    bloco.appendChild(titulo);
    bloco.appendChild(paragrafo((carro.setor || '') + ' · ' + (carro.prestadorNome || 'Sem nome')));
    bloco.appendChild(paragrafo((carro.tempo || '') + (carro.atrasoMin ? ' · atraso ' + GestoesLogica().fmtDuracao(carro.atrasoMin) : '')));
    bloco.addEventListener('click', () => {
      osAberta = carro.os || '';
      filtro.busca = carro.os || '';
      if ($('busca-carro')) $('busca-carro').value = filtro.busca;
      telaAtual = 'setores';
      desenhar();
    });
    cartoes.appendChild(bloco);
  });
  caixa.appendChild(cartoes);
}

function desenharQuadrosEquipe(painel) {
  const equipes = limpar('lista-equipes');
  if (!equipes) return;
  if (dados.listasIndisponiveis) {
    equipes.appendChild(paragrafo('Não foi possível carregar as equipes agora. Atualize a página para tentar de novo.'));
    return;
  }
  const ativas = (dados.equipes || []).filter((equipe) => equipe.status === 'ativa');
  const arquivadas = (dados.equipes || []).filter((equipe) => equipe.status !== 'ativa');
  if (!ativas.length) equipes.appendChild(paragrafo('Nenhuma equipe ainda. Crie a primeira no quadro acima.'));
  const vinculos = painel.vinculos || dados.vinculos || [];
  ativas.concat([{ id: '', nome: 'Sem equipe', status: 'ativa' }]).forEach((equipe) => {
    const quadro = document.createElement('article');
    quadro.className = 'ux-quadro';
    quadro.dataset.equipe = equipe.id || '';
    quadro.addEventListener('dragover', (ev) => { ev.preventDefault(); quadro.classList.add('alvo'); });
    quadro.addEventListener('dragleave', () => quadro.classList.remove('alvo'));
    quadro.addEventListener('drop', (ev) => {
      ev.preventDefault();
      quadro.classList.remove('alvo');
      const vinculoId = ev.dataTransfer.getData('text/plain');
      if (vinculoId) moverPrestador(vinculoId, equipe.id || null);
    });
    const topo = document.createElement('div');
    topo.className = 'ux-linha';
    const nome = document.createElement('b');
    nome.textContent = equipe.nome || 'Sem nome';
    topo.appendChild(nome);
    if (equipe.id) topo.appendChild(selo('Ativa'));
    quadro.appendChild(topo);
    if (equipe.id) {
      const acoes = document.createElement('div');
      acoes.className = 'ux-acoes';
      acoes.appendChild(botao('Editar nome', () => editarNomeEquipe(equipe)));
      acoes.appendChild(botao('Arquivar', () => {
        if (!window.confirm('Arquivar a equipe ' + (equipe.nome || '') + '? Os carros e o histórico ficam guardados.')) return;
        arquivarEquipe(equipe);
      }));
      acoes.appendChild(botao('+ Adicionar prestador', () => {
        if ($('conv-equipe')) $('conv-equipe').value = equipe.id;
        equipeConviteTocada = true;
        if ($('conv-email')) $('conv-email').focus();
        telaAtual = 'equipes';
      }));
      quadro.appendChild(acoes);
    }
    const idsAtivas = {};
    ativas.forEach((item) => { idsAtivas[item.id] = true; });
    const pessoas = vinculos.filter((item) => {
      if (item.status === 'revogado') return false;
      const equipePessoa = item.equipe_id || item.equipeId || '';
      if (!equipe.id) return !equipePessoa || !idsAtivas[equipePessoa];
      return equipePessoa === equipe.id;
    });
    if (!pessoas.length) quadro.appendChild(paragrafo(equipe.id ? 'Nenhum prestador nesta equipe.' : 'Prestadores sem equipe ativa. Dá para mover daqui.'));
    pessoas.forEach((pessoa) => quadro.appendChild(cartaoPrestador(pessoa, ativas, dados.equipes || [])));
    equipes.appendChild(quadro);
  });
  arquivadas.forEach((equipe) => {
    const bloco = document.createElement('div');
    bloco.className = 'ux-item';
    bloco.appendChild(paragrafo((equipe.nome || 'Sem nome') + ' · Arquivada. O histórico continua guardado.'));
    equipes.appendChild(bloco);
  });
}

function cartaoPrestador(pessoa, equipes, todas) {
  const equipeAtual = (todas || []).find((item) => item.id === (pessoa.equipe_id || pessoa.equipeId));
  const bloco = document.createElement('div');
  bloco.className = 'ux-pessoa';
  bloco.draggable = true;
  bloco.addEventListener('dragstart', (ev) => {
    ev.dataTransfer.setData('text/plain', pessoa.vinculo || pessoa.id || '');
  });
  const nome = document.createElement('b');
  nome.textContent = T.nomePrestador(pessoa);
  bloco.appendChild(nome);
  bloco.appendChild(paragrafo(pessoa.email || ''));
  bloco.appendChild(selo(pessoa.status || 'sem status'));
  if (equipeAtual && equipeAtual.status !== 'ativa') bloco.appendChild(paragrafo('Estava na equipe ' + equipeAtual.nome + ', arquivada.'));
  const mover = document.createElement('label');
  mover.textContent = 'Mover para equipe';
  const select = document.createElement('select');
  const vazio = document.createElement('option');
  vazio.value = '';
  vazio.textContent = 'Sem equipe';
  select.appendChild(vazio);
  (equipes || []).forEach((equipe) => {
    const opcao = document.createElement('option');
    opcao.value = equipe.id;
    opcao.textContent = equipe.nome;
    select.appendChild(opcao);
  });
  select.value = pessoa.equipe_id || pessoa.equipeId || '';
  select.addEventListener('change', () => moverPrestador(pessoa.vinculo || pessoa.id, select.value || null));
  mover.appendChild(select);
  bloco.appendChild(mover);
  return bloco;
}

function GestoesLogica() {
  return globalThis.FolhaGestaoProducao;
}

function linhaOs(card) {
  const etapas = card.etapas || [];
  const atual = etapas.find((etapa) => !etapa.dataTermino) || etapas[etapas.length - 1] || {};
  const pausas = etapas.reduce((n, etapa) => n + ((etapa.pausasOperacao || []).length), 0);
  return {
    os: card.os || 'Sem OS',
    veiculo: card.veiculo || 'Veículo não informado',
    setor: atual.setor || atual.grupo || '',
    status: atual.situacao || '',
    inicio: [atual.dataInicio, atual.horaInicioTexto].filter(Boolean).join(' '),
    tempo: atual.tempo || '',
    sla: card.slaTexto || '',
    pausas: pausas,
    slaNum: card.slaRealMin == null ? -1 : card.slaRealMin,
    recente: card.recencia || ''
  };
}

function desenharTabelaOs(lista, vazioTexto) {
  const caixa = limpar('tabela-os');
  if (!caixa) return;
  if (!lista.length) {
    caixa.appendChild(paragrafo(vazioTexto));
    return;
  }
  const linhas = lista.map(linhaOs).sort((a, b) => {
    const chave = ordemOs.chave;
    const va = chave === 'pausas' || chave === 'sla' || chave === 'recente'
      ? (chave === 'sla' ? a.slaNum : (chave === 'pausas' ? a.pausas : a.recente))
      : String(a[chave] || '');
    const vb = chave === 'pausas' || chave === 'sla' || chave === 'recente'
      ? (chave === 'sla' ? b.slaNum : (chave === 'pausas' ? b.pausas : b.recente))
      : String(b[chave] || '');
    if (va < vb) return -1 * ordemOs.dir;
    if (va > vb) return 1 * ordemOs.dir;
    return 0;
  });
  const wrap = document.createElement('div');
  wrap.className = 'ux-tabela-wrap';
  const tabela = document.createElement('table');
  tabela.className = 'ux-tabela';
  const cab = document.createElement('thead');
  const trh = document.createElement('tr');
  [['os', 'OS'], ['veiculo', 'Veículo'], ['setor', 'Setor'], ['status', 'Status'], ['inicio', 'Início'], ['tempo', 'Tempo útil'], ['sla', 'SLA esperado e real'], ['pausas', 'Pausas']].forEach((par) => {
    const th = document.createElement('th');
    if (par[0] === 'pausas') th.className = 'num';
    const botao = document.createElement('button');
    botao.type = 'button';
    botao.textContent = par[1] + (ordemOs.chave === par[0] ? (ordemOs.dir > 0 ? ' ↑' : ' ↓') : '');
    botao.addEventListener('click', () => {
      if (ordemOs.chave === par[0]) ordemOs.dir *= -1;
      else ordemOs = { chave: par[0], dir: 1 };
      desenhar();
    });
    th.appendChild(botao);
    trh.appendChild(th);
  });
  cab.appendChild(trh);
  tabela.appendChild(cab);
  const corpo = document.createElement('tbody');
  linhas.forEach((item) => {
    const tr = document.createElement('tr');
    [item.os, item.veiculo, item.setor, item.status, item.inicio, item.tempo, item.sla].forEach((valor) => {
      const td = document.createElement('td');
      td.textContent = valor;
      tr.appendChild(td);
    });
    tr.addEventListener('click', () => {
      osAberta = item.os;
      filtro.busca = item.os;
      if ($('busca-carro')) $('busca-carro').value = item.os;
      desenhar();
    });
    const tdP = document.createElement('td');
    tdP.className = 'num';
    tdP.textContent = String(item.pausas);
    tr.appendChild(tdP);
    corpo.appendChild(tr);
  });
  tabela.appendChild(corpo);
  wrap.appendChild(tabela);
  caixa.appendChild(wrap);
}

function cartaoOs(card) {
  const bloco = document.createElement('article');
  bloco.className = 'ux-item';
  const os = document.createElement('div');
  os.className = 'ux-os';
  os.textContent = card.os || 'Sem OS';
  bloco.appendChild(os);
  const veiculo = document.createElement('p');
  veiculo.textContent = card.veiculo || 'Veículo não informado';
  bloco.appendChild(veiculo);
  bloco.appendChild(paragrafo('SLA da OS: ' + (card.slaTexto || 'sem cálculo')));
  (card.etapas || []).forEach((etapa) => bloco.appendChild(linhaEtapa(etapa)));
  if (osAberta && osAberta === card.os) bloco.classList.add('alerta');
  return bloco;
}

function linhaEtapa(etapa) {
  const linha = document.createElement('div');
  linha.className = 'ux-etapa' + (etapa.atrasado ? ' atrasado' : (etapa.dataTermino ? ' ok' : ''));
  const titulo = document.createElement('b');
  titulo.textContent = (etapa.setor || 'Setor') + ' · ' + (etapa.prestadorNome || 'Sem prestador');
  linha.appendChild(titulo);
  linha.appendChild(selo(etapa.situacao));
  const horarios = [];
  if (etapa.dataInicio) horarios.push('Início ' + etapa.dataInicio + (etapa.horaInicioTexto ? ' ' + etapa.horaInicioTexto : ''));
  if (etapa.horaPausaTexto) horarios.push('pausa ' + etapa.horaPausaTexto);
  if (etapa.dataTermino) horarios.push('término ' + etapa.dataTermino + (etapa.horaTerminoTexto ? ' ' + etapa.horaTerminoTexto : ''));
  else horarios.push('em aberto');
  if (!etapa.horaInicio && !etapa.horaTermino) horarios.push('Horário não informado');
  linha.appendChild(paragrafo(horarios.join(' · ')));
  if (etapa.tempo && etapa.tempo !== 'Horário não informado') linha.appendChild(paragrafo('Tempo útil ' + etapa.tempo));
  if (String(etapa.tempo || '').indexOf(' de ') >= 0) {
    const barra = document.createElement('div');
    barra.className = 'ux-bar' + (etapa.atrasado ? ' atrasado' : '');
    const marca = document.createElement('i');
    marca.style.width = Math.max(0, Math.min(100, etapa.pct || 0)) + '%';
    barra.appendChild(marca);
    linha.appendChild(barra);
  }
  (etapa.pausasOperacao || []).forEach((pausa) => linha.appendChild(paragrafo('Pausa: ' + (pausa.outro || pausa.motivo || 'sem motivo'))));
  (etapa.expediente || []).forEach(() => linha.appendChild(seloFim()));
  (etapa.almoco || []).forEach(() => linha.appendChild(seloAlmoco()));
  return linha;
}

function cartaoCarro(carro) {
  const bloco = document.createElement('article');
  bloco.className = 'ux-item';
  const os = document.createElement('div');
  os.className = 'ux-os';
  os.textContent = carro.os || 'Sem OS';
  bloco.appendChild(os);
  const veiculo = document.createElement('p');
  veiculo.textContent = carro.veiculo || 'Veículo não informado';
  bloco.appendChild(veiculo);
  bloco.appendChild(selo(carro.setor));
  bloco.appendChild(selo(carro.situacao));
  if (carro.prestadorNome) bloco.appendChild(selo(carro.prestadorNome));
  if (String(carro.tempo || '').indexOf(' de ') >= 0) {
    const barra = document.createElement('div');
    barra.className = 'ux-bar' + (carro.atrasado ? ' atrasado' : '');
    const marca = document.createElement('i');
    marca.style.width = Math.max(0, Math.min(100, carro.pct || 0)) + '%';
    barra.appendChild(marca);
    bloco.appendChild(barra);
  }
  const tempo = document.createElement('p');
  tempo.className = 'hint';
  tempo.textContent = carro.tempo;
  bloco.appendChild(tempo);
  (carro.pausasOperacao || []).forEach((pausa) => bloco.appendChild(paragrafo('Pausa: ' + (pausa.outro || pausa.motivo || 'sem motivo'))));
  (carro.expediente || []).forEach(() => bloco.appendChild(seloFim()));
  return bloco;
}

function selo(rotulo) {
  const el = document.createElement('span');
  const s = String(rotulo || '').toLowerCase();
  let cor = '';
  if (s === 'ativa' || s === 'ativo' || s === 'finalizado' || s === 'rascunho') cor = ' ok';
  else if (s === 'arquivada' || s === 'cancelado' || s === 'revogado') cor = ' fim';
  el.className = 'ux-selo' + cor;
  el.textContent = rotulo || '';
  return el;
}

function seloFim() {
  const el = selo('Fim de expediente');
  el.classList.add('fim');
  return el;
}

function seloAlmoco() {
  const el = selo('Almoço/café');
  el.classList.add('fim');
  return el;
}

function pintarPrestador() {
  const titulo = $('tela-prestador').querySelector('h2');
  const c = conviteGestor;
  titulo.textContent = 'Precisa de convite';
  texto('st-prestador', 'Esta área é para o gestor. Peça um convite ao gestor da empresa.');
  $('btn-aceitar-gestor').classList.toggle('hidden', !(c && c.situacao === 'convite'));
  $('btn-verificar-gestor').classList.toggle('hidden', !(c && (c.situacao === 'aguardando' || c.situacao === 'erro')));
  $('dica-prestador').classList.toggle('hidden', !!c);
  if ($('passos-gestor')) $('passos-gestor').classList.toggle('hidden', !c);
  if (!c) return;
  const empresa = c.empresa_nome || 'sua empresa';
  if (c.situacao === 'convite') {
    titulo.textContent = 'Você recebeu um convite de gestor';
    texto('st-prestador', 'Você foi convidado para gerenciar ' + empresa + '. Toque em Aceitar para continuar.');
  } else if (c.situacao === 'aguardando') {
    titulo.textContent = 'Aguardando confirmação do Dono';
    texto('st-prestador', 'Convite aceito para ' + empresa + '. A Gestão abre automaticamente aqui assim que o Dono confirmar.');
  } else if (c.situacao === 'recusado') {
    titulo.textContent = 'Convite não confirmado';
    texto('st-prestador', 'O Dono não confirmou seu acesso a ' + empresa + '. Fale com ele se precisar de acesso.');
  } else {
    titulo.textContent = 'Não foi possível conferir o convite';
    texto('st-prestador', 'Tente verificar de novo em alguns instantes.');
  }
}

function pararEsperaGestor() {
  clearInterval(esperaGestor);
  esperaGestor = 0;
}

async function verificarGestor() {
  if (!conviteGestor || estado.demonstracao || conferindo || aceitandoGestor) return;
  await conferir();
}

$('btn-aceitar-gestor').addEventListener('click', async () => {
  if (aceitandoGestor || conferindo || !conviteGestor || conviteGestor.situacao !== 'convite') return;
  const b = $('btn-aceitar-gestor');
  aceitandoGestor = true;
  b.disabled = true;
  try {
    const r = await criarChamada(supabaseAtual)('painel_aceitar_convite', { p_codigo: conviteGestor.codigo });
    if (!r.ok) {
      if (r.tipo === 'sessao_expirada') return tratar(r.tipo);
      await conferir();
      texto('st-aceite-gestor', 'Não foi possível aceitar o convite. Confira o estado acima e tente de novo.');
      return;
    }
    texto('st-aceite-gestor', '');
    conviteGestor = { situacao: 'aguardando', empresa_nome: conviteGestor.empresa_nome };
    desenhar();
    await conferir();
  } finally {
    aceitandoGestor = false;
    b.disabled = false;
  }
});
$('btn-verificar-gestor').addEventListener('click', verificarGestor);
document.addEventListener('visibilitychange', () => {
  if (document.hidden) return;
  verificarGestor();
  atualizarAoVivo();
});
window.addEventListener('focus', () => { verificarGestor(); atualizarAoVivo(); });

function entrarDemonstracao() {
  dados = T.exemploLocal();
  dados.periodo = periodoEscolhido;
  equipeConviteTocada = false;
  filtro = { equipe: '', prestador: '', setor: '', situacao: '', busca: '' };
  equipeAberta = '';
  estado.demonstracao = true;
  estado.situacao = '';
  estado.papel = 'gerente';
  telaAtual = 'inicio';
  desenhar();
}

async function salvarSla(setor, horas, minutos) {
  const prazo = GestoesLogica().prazoDecimal(horas, minutos == null ? 0 : minutos);
  if (prazo == null) { texto('st-empresa', 'Informe horas e minutos válidos.'); return; }
  if (estado.demonstracao) {
    dados.sla = dados.sla.map((item) => item.setor === setor ? { setor: setor, prazoHoras: prazo, manual: true } : item);
    texto('st-empresa', T.ROTULO_EXEMPLO);
    desenhar();
    return;
  }
  const supabase = supabaseAtual;
  if (!supabase || !estado.empresaId) return;
  const r = await criarChamada(supabase)('gestao_sla_definir', { p_empresa: estado.empresaId, p_setor: setor, p_horas: prazo });
  if (!r.ok) return tratar(r.tipo);
  slaManual[setor] = true;
  await carregarGerente();
}

async function editarNomeEquipe(equipe) {
  const nome = window.prompt('Novo nome da equipe', equipe.nome || '');
  if (nome == null) return;
  const limpo = String(nome).trim().replace(/\s+/g, ' ');
  if (!limpo) { texto('st-equipe', 'Digite o nome da equipe.'); return; }
  const repetida = (dados.equipes || []).find((item) => item.id !== equipe.id && chaveEquipe(item.nome) === chaveEquipe(limpo));
  if (repetida) {
    texto('st-equipe', 'Já existe uma equipe chamada ' + repetida.nome + '. Use outro nome.');
    return;
  }
  if (estado.demonstracao) {
    equipe.nome = limpo;
    desenhar();
    return;
  }
  const r = await criarChamada(supabaseAtual)('gestao_renomear_equipe', { p_equipe: equipe.id, p_nome: limpo });
  if (!r.ok) {
    if (r.tipo === 'sql_ausente') { texto('st-equipe', 'O banco ainda não aceita renomear equipe. O nome atual continua igual.'); return; }
    return tratar(r.tipo);
  }
  equipe.nome = limpo;
  desenhar();
  await carregarGerente();
}

async function moverPrestador(vinculoId, equipeId) {
  if (!vinculoId) return;
  const vinculo = (dados.vinculos || []).find((item) => (item.vinculo || item.id) === vinculoId);
  if (!vinculo) return;
  if (estado.demonstracao) {
    vinculo.equipe_id = equipeId;
    desenhar();
    return;
  }
  const r = await criarChamada(supabaseAtual)('gestao_mover_prestador', { p_vinculo: vinculoId, p_equipe: equipeId });
  if (!r.ok) {
    if (r.tipo === 'sql_ausente') { texto('st-equipe', 'O banco ainda não aceita mover prestador. A equipe atual continua igual.'); return; }
    return tratar(r.tipo);
  }
  vinculo.equipe_id = equipeId;
  desenhar();
  await carregarGerente();
}

async function arquivarEquipe(equipe) {
  if (estado.demonstracao) {
    equipe.status = 'arquivada';
    desenhar();
    return;
  }
  const r = await criarChamada(supabaseAtual)('gestao_arquivar_equipe', { p_equipe: equipe.id });
  if (!r.ok) return tratar(r.tipo);
  await carregarGerente();
}

async function cancelarConvite(convite) {
  if (estado.demonstracao) {
    convite.status = 'cancelado';
    desenhar();
    return;
  }
  const r = await criarChamada(supabaseAtual)('gestao_cancelar_convite', { p_convite: convite.id });
  if (!r.ok) return tratar(r.tipo);
  await carregarGerente();
}

function tratar(tipo) {
  if (tipo === 'sql_ausente') { estado.sqlAusente = true; estado.demonstracao = false; }
  else estado.situacao = tipo;
  desenhar();
}

async function carregarGerente() {
  const supabase = supabaseAtual;
  const chamar = criarChamada(supabase);
  const empresa = estado.empresaId;
  const carros = await chamar('gestao_listar_carros', { p_empresa: empresa });
  if (!carros.ok) return tratar(carros.tipo);
  const vinculos = await chamar('gestao_listar_vinculos', { p_empresa: empresa });
  if (!vinculos.ok) return tratar(vinculos.tipo);
  const sla = await chamar('gestao_sla_listar', { p_empresa: empresa });
  if (!sla.ok) return tratar(sla.tipo);
  const listas = await chamar('gestao_listar_equipes_convites', { p_empresa: empresa });
  if (!listas.ok && listas.tipo === 'sessao_expirada') return tratar(listas.tipo);
  const periodo = periodoAtual();
  dados = {
    empresaNome: estado.empresaNome,
    inicio: periodo.inicio,
    fim: periodo.fim,
    agora: periodo.agora,
    periodo: periodoEscolhido,
    carros: carros.data || [],
    vinculos: vinculos.data || [],
    sla: (sla.data || []).map((item) => Object.assign({}, item, { manual: slaManual[item.setor] === true })),
    equipes: listas.ok && listas.data ? (listas.data.equipes || []) : [],
    convites: listas.ok && listas.data ? (listas.data.convites || []) : [],
    listasIndisponiveis: !listas.ok
  };
  atualizadoEm = Date.now();
  const salvo = guardarCampos();
  desenhar();
  restaurarCampos(salvo);
}

async function atualizarAoVivo() {
  if (atualizando || estado.demonstracao || !estado.sessao) return;
  if (!(estado.papel === 'gerente' || estado.papel === 'gestor' || estado.papel === 'equipe' || estado.papel === 'lider')) return;
  if (campoFocado()) return;
  atualizando = true;
  try {
    await carregarGerente();
  } finally {
    atualizando = false;
  }
}

function agendarAtualizacao() {
  clearInterval(refreshTimer);
  refreshTimer = setInterval(() => { if (!document.hidden) atualizarAoVivo(); }, 30000);
}

async function carregarPrestador(posicao) {
  const supabase = supabaseAtual;
  const visto = await criarChamada(supabase)('gestao_dispositivo_ver');
  if (!visto.ok) return tratar(visto.tipo);
  const aberto = await criarChamada(supabase)('gestao_dispositivo_abrir', { p_dispositivo: aparelhoLocal(), p_rotulo: 'Este navegador' });
  if (!aberto.ok) return tratar(aberto.tipo);
  dados = {
    empresaNome: posicao.empresa_nome || '',
    statusVinculo: posicao.status || '',
    vinculo: posicao.vinculo || '',
    dispositivo: aberto.data && aberto.data.motivo === 'troca_pendente' ? { ativo: false, rotulo: 'Há outro celular ativo' } : (visto.data || { ativo: false })
  };
  desenhar();
}

async function conferir() {
  if (conferindo) return;
  conferindo = true;
  try {
    await conferirAcesso();
  } finally {
    conferindo = false;
  }
}

async function conferirAcesso() {
  const supabase = supabaseAtual;
  if (!supabase) { estado.situacao = 'erro_temporario'; desenhar(); return; }
  const chamar = criarChamada(supabase);
  const posicao = await chamar('gestao_minha_posicao');
  if (!posicao.ok) return tratar(posicao.tipo);
  estado.sqlAusente = false;
  estado.situacao = '';
  estado.papel = posicao.data.papel || 'nenhum';
  estado.empresaId = posicao.data.empresa_id || null;
  estado.empresaNome = posicao.data.empresa_nome || '';
  estado.dono = false;
  const slugPagina = M.slugDaPagina(window.location);
  if (slugPagina && estado.papel && estado.papel !== 'nenhum') {
    const minha = await chamar('gestao_minha_marca');
    const slugConta = minha.ok && minha.data && minha.data.slug ? M.slugLimpo(minha.data.slug) : '';
    if (slugConta && slugConta !== slugPagina) {
      try { await supabase.auth.signOut({ scope: 'local' }); } catch (_) {}
      estado.sessao = false;
      estado.situacao = '';
      estado.papel = 'nenhum';
      texto('st-entrada', 'Esta conta não pertence a esta empresa.');
      desenhar();
      return;
    }
    if (minha.ok && minha.data) aplicarMarca(M.marcaPublica(Object.assign({ slug: slugConta || slugPagina }, minha.data), FOLHA_ZERO_TESTE.url));
  }
  if (estado.papel === 'gerente' || estado.papel === 'gestor' || estado.papel === 'equipe' || estado.papel === 'lider') {
    conviteGestor = null;
    pararEsperaGestor();
    await carregarGerente();
    agendarAtualizacao();
    return;
  }
  const eu = await chamar('painel_eu');
  estado.dono = !!(eu.ok && eu.data && eu.data.dono);
  let situacao = null;
  const gestor = await chamar('painel_minha_situacao_gestor');
  if (!gestor.ok && gestor.tipo === 'sessao_expirada') return tratar(gestor.tipo);
  if (gestor.ok && gestor.data && gestor.data.situacao !== 'nenhum') {
    situacao = gestor.data;
  } else if (!gestor.ok) {
    const antigo = await chamar('painel_meu_convite_gestor');
    if (antigo.ok && antigo.data && antigo.data.pendente) {
      situacao = Object.assign({ situacao: 'convite' }, antigo.data);
    } else if (conviteGestor && conviteGestor.situacao === 'aguardando') {
      situacao = conviteGestor;
    } else if (!antigo.ok && !estado.dono) {
      situacao = { situacao: 'erro' };
    }
  }
  conviteGestor = situacao;
  pararEsperaGestor();
  if (situacao) {
    estado.dono = false;
    estado.papel = 'prestador';
    if (situacao.situacao === 'aguardando') {
      esperaGestor = setInterval(() => { if (!document.hidden) verificarGestor(); }, 10000);
    }
    desenhar();
    return;
  }
  if (estado.dono) { estado.emailDono = eu.data.email || ''; desenhar(); return; }
  await carregarPrestador(posicao.data);
}

async function sair() {
  const supabase = supabaseAtual || cliente();
  try { if (supabase) await supabase.auth.signOut(); } catch (_) {}
  window.location.reload();
}

async function entrarDeNovo() {
  const supabase = supabaseAtual || cliente();
  if (!supabase) return;
  try { await supabase.auth.signOut({ scope: 'local' }); } catch (_) {}
  const r = await G.iniciarGoogleProducao(supabase, window.location, (url) => { window.location.assign(url); });
  if (!r.ok) texto('st-expirada-extra', 'O Google desta página ainda depende do endereço de retorno autorizado no projeto.');
}

function mostrarCarga(ligada) {
  const el = $('st-carregando');
  if (el) el.hidden = !ligada;
}

let iniciando = false;
let clienteEscutado = null;

async function iniciar() {
  if (iniciando) return;
  iniciando = true;
  const aviso = G.erroVisivelNaUrl(window.location.href);
  if (aviso) texto('st-entrada', aviso);
  mostrarCarga(true);
  try {
    const supabase = supabaseAtual || cliente();
    supabaseAtual = supabase;
    if (!supabase) {
      texto('st-entrada', 'Não foi possível abrir a Gestão agora.');
      desenhar();
      return;
    }
    if (clienteEscutado !== supabase) {
      clienteEscutado = supabase;
      supabase.auth.onAuthStateChange((evento, sessao) => {
        if (evento === 'SIGNED_OUT') {
          pararEsperaGestor();
          return;
        }
        if ((evento === 'SIGNED_IN' || evento === 'INITIAL_SESSION') && sessao) {
          setTimeout(async () => {
            if (!estado.sessao && !estado.demonstracao && supabaseAtual === supabase) {
              estado.sessao = true;
              await conferir();
            }
          }, 0);
        }
      });
    }
    let sess;
    try { sess = await supabase.auth.getSession(); }
    catch (_) { estado.situacao = 'erro_temporario'; desenhar(); return; }
    const usuario = sess.data && sess.data.session && sess.data.session.user;
    if (!usuario) { estado.sessao = false; desenhar(); return; }
    estado.sessao = true;
    try { sessionStorage.removeItem('folhazero_volta'); } catch (_) {}
    await conferir();
    const url = new URL(window.location.href);
    if (url.searchParams.has('code')) {
      url.searchParams.delete('code');
      window.history.replaceState(window.history.state, '', url.pathname + url.search + url.hash);
    }
  } finally {
    iniciando = false;
    mostrarCarga(false);
  }
}

document.querySelectorAll('#nav-gerente [data-tela]').forEach((el) => {
  el.addEventListener('click', () => { telaAtual = el.getAttribute('data-tela'); desenhar(); });
});
$('btn-sair-topo').addEventListener('click', sair);
if ($('btn-sair-menu')) $('btn-sair-menu').addEventListener('click', sair);
$('btn-sair-demo').addEventListener('click', () => {
  estado.demonstracao = false;
  estado.papel = '';
  dados = null;
  filtro = { equipe: '', prestador: '', setor: '', situacao: '', busca: '' };
  equipeAberta = '';
  if (estado.sessao) conferir();
  else desenhar();
});
$('busca-carro').addEventListener('input', () => { filtro.busca = $('busca-carro').value; desenhar(); });
$('btn-demo-entrada').addEventListener('click', entrarDemonstracao);
if ($('btn-demo-dono')) $('btn-demo-dono').addEventListener('click', entrarDemonstracao);
if ($('form-dono-empresa')) $('form-dono-empresa').addEventListener('submit', async (ev) => {
  ev.preventDefault();
  const nome = ($('dono-empresa-nome') && $('dono-empresa-nome').value || '').trim().replace(/\s+/g, ' ');
  if (!nome) { texto('st-dono', 'Digite o nome da empresa.'); return; }
  const supabase = supabaseAtual;
  if (!supabase || !estado.emailDono) { texto('st-dono', 'Entre de novo com a conta do Dono.'); return; }
  const chamar = criarChamada(supabase);
  const lista = await chamar('painel_listar_empresas');
  if (!lista.ok) { texto('st-dono', 'Não foi possível ler as empresas agora.'); return; }
  const chave = nome.toLowerCase();
  const existente = (lista.data || []).find((item) => String(item.nome || '').trim().replace(/\s+/g, ' ').toLowerCase() === chave);
  let codigo = '';
  if (existente) {
    const convite = await chamar('painel_criar_convite', { p_email: estado.emailDono, p_tipo: 'gerente', p_empresa: existente.id });
    if (!convite.ok) { texto('st-dono', 'Não foi possível criar o convite agora.'); return; }
    codigo = convite.data && convite.data.codigo;
  } else {
    const criada = await chamar('painel_criar_empresa', { p_nome: nome, p_email: estado.emailDono });
    if (!criada.ok) { texto('st-dono', 'Não foi possível cadastrar a empresa agora.'); return; }
    codigo = criada.data && criada.data.codigo;
  }
  const aceito = await chamar('painel_aceitar_convite', { p_codigo: codigo });
  if (!aceito.ok) { texto('st-dono', 'A empresa foi preparada, mas o aceite não concluiu.'); return; }
  const pedidos = await chamar('painel_listar_pedidos');
  const meu = ((pedidos.ok && pedidos.data) || []).find((item) => item.status === 'pendente' && String(item.email || '').toLowerCase() === String(estado.emailDono).toLowerCase());
  if (!meu) { texto('st-dono', 'O pedido não apareceu. Abra o Painel e confirme.'); return; }
  const decisao = await chamar('painel_decidir_pedido', { p_pedido: meu.id, p_aprovar: true });
  if (!decisao.ok) { texto('st-dono', 'Não foi possível confirmar o gestor agora.'); return; }
  texto('st-dono', 'Empresa pronta. Abrindo a Gestão.');
  await conferir();
});
$('btn-demo-sql').addEventListener('click', entrarDemonstracao);
$('btn-demo-sql').addEventListener('click', entrarDemonstracao);
if ($('btn-sair')) $('btn-sair').addEventListener('click', sair);
$('btn-sair-expirada').addEventListener('click', sair);
$('btn-sair-temporario').addEventListener('click', sair);
$('btn-sair-sql').addEventListener('click', sair);
$('btn-sair-prestador').addEventListener('click', sair);
$('btn-entrar-de-novo').addEventListener('click', entrarDeNovo);
$('btn-tentar').addEventListener('click', () => { estado.situacao = ''; iniciar(); });
$('btn-google').addEventListener('click', async () => {
  const supabase = cliente();
  if (!supabase) return;
  const r = await G.iniciarGoogleProducao(supabase, window.location, (url) => { window.location.assign(url); });
  if (!r.ok) texto('st-entrada', 'O Google desta página ainda depende do endereço de retorno autorizado no projeto.');
});
$('form-entrar').addEventListener('submit', async (ev) => {
  ev.preventDefault();
  const supabase = cliente();
  if (!supabase) return;
  const r = await C.entrarComCodigo(FOLHA_ZERO_TESTE, $('acesso-email').value, $('acesso-codigo') && $('acesso-codigo').value, M.slugDaPagina(window.location));
  if ($('acesso-codigo')) $('acesso-codigo').value = '';
  if (!r.ok) { texto('st-login', r.mensagem); return; }
  const { error } = await supabase.auth.verifyOtp({ token_hash: r.hashed_token, type: 'magiclink' });
  if (error) { texto('st-login', 'Não foi possível entrar agora. Peça um código novo.'); return; }
  estado.sessao = true;
  supabaseAtual = supabase;
  await conferir();
});
if ($('form-senha')) $('form-senha').addEventListener('submit', async (ev) => {
  ev.preventDefault();
  const supabase = cliente();
  if (!supabase) return;
  const r = await S.entrar(supabase, $('acesso-email').value, $('acesso-senha').value);
  $('acesso-senha').value = '';
  texto('st-login', r.mensagem);
  if (r.ok && r.motivo === 'entrou') { estado.sessao = true; supabaseAtual = supabase; await conferir(); }
});
$('filtro-equipe').addEventListener('change', () => { filtro.equipe = $('filtro-equipe').value; desenhar(); });
$('filtro-prestador').addEventListener('change', () => { filtro.prestador = $('filtro-prestador').value; desenhar(); });
if ($('conv-equipe')) $('conv-equipe').addEventListener('change', () => { equipeConviteTocada = true; });
let salvandoEquipe = false;
let salvandoConvite = false;

function chaveEquipe(nome) {
  return String(nome || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').trim().replace(/\s+/g, ' ').toLocaleLowerCase('pt-BR');
}

$('form-equipe').addEventListener('submit', async (ev) => {
  ev.preventDefault();
  if (salvandoEquipe) return;
  const nome = $('equipe-nome').value.trim().replace(/\s+/g, ' ');
  if (!nome) { texto('st-equipe', 'Digite o nome da equipe.'); return; }
  const b = $('form-equipe').querySelector('button[type="submit"]');
  salvandoEquipe = true;
  b.disabled = true;
  try {
    if (!estado.demonstracao) {
      const atual = await criarChamada(supabaseAtual)('gestao_listar_equipes_convites', { p_empresa: estado.empresaId });
      if (!atual.ok) {
        if (atual.tipo === 'sessao_expirada') return tratar(atual.tipo);
        texto('st-equipe', 'Não foi possível conferir as equipes existentes. Tente de novo.');
        return;
      }
      dados.equipes = (atual.data && atual.data.equipes) || [];
    }
    const repetida = (dados.equipes || []).find((item) => chaveEquipe(item.nome) === chaveEquipe(nome));
    if (repetida) {
      desenhar();
      texto('st-equipe', 'Já existe uma equipe chamada ' + repetida.nome + (repetida.status === 'arquivada' ? ' (arquivada)' : '') + '. Use outro nome.');
      return;
    }
    if (estado.demonstracao) {
      dados.equipes.push({ id: 'local-' + dados.equipes.length, nome: nome, status: 'ativa' });
      desenhar();
    } else {
      const r = await criarChamada(supabaseAtual)('gestao_criar_equipe', { p_empresa: estado.empresaId, p_nome: nome });
      if (!r.ok) {
        if (r.tipo === 'sessao_expirada') return tratar(r.tipo);
        texto('st-equipe', 'Não foi possível criar a equipe. Confira a lista antes de tentar de novo.');
        await carregarGerente();
        return;
      }
      const novaId = r.data && (r.data.equipe || r.data.id);
      dados.equipes = (dados.equipes || []).concat([{ id: novaId || ('nova-' + Date.now()), nome: nome, status: 'ativa' }]);
      desenhar();
      await carregarGerente();
    }
    $('equipe-nome').value = '';
    texto('st-equipe', 'Equipe ' + nome + ' criada. Agora use Convidar prestador para colocar pessoas nela.');
  } finally {
    salvandoEquipe = false;
    b.disabled = false;
  }
});

$('form-convite').addEventListener('submit', async (ev) => {
  ev.preventDefault();
  if (salvandoConvite) return;
  const email = $('conv-email').value.trim();
  const equipe = $('conv-equipe').value || null;
  if (!email) { texto('st-convite', 'Digite o e-mail do prestador.'); return; }
  const b = $('form-convite').querySelector('button[type="submit"]');
  salvandoConvite = true;
  b.disabled = true;
  try {
    let codigoConvite = '';
    if (estado.demonstracao) {
      codigoConvite = 'exemplo11';
      dados.convites.push({ id: 'local-c', codigo: codigoConvite, email: email, equipe_id: equipe, status: 'rascunho' });
      desenhar();
    } else {
      const r = await criarChamada(supabaseAtual)('gestao_criar_convite', { p_empresa: estado.empresaId, p_email: email, p_equipe: equipe });
      if (!r.ok) {
        if (r.tipo === 'sessao_expirada') return tratar(r.tipo);
        texto('st-convite', 'Não foi possível gerar o convite. Confira o e-mail e a lista de convites antes de tentar de novo.');
        await carregarGerente();
        return;
      }
      codigoConvite = r.data && r.data.codigo || '';
      dados.convites = (dados.convites || []).concat([{ id: 'novo-' + Date.now(), codigo: codigoConvite, email: email, equipe_id: equipe, status: 'rascunho' }]);
      desenhar();
      await carregarGerente();
    }
    $('conv-email').value = '';
    texto('st-convite', (estado.demonstracao ? 'Exemplo local. ' : '') + 'Convite criado para ' + email + '. O prestador entra no app com este e-mail e aceita na aba Conta. Se precisar, copie o código do convite. O código de acesso de 6 números é outra coisa. Nenhum e-mail foi enviado.');
  } finally {
    salvandoConvite = false;
    b.disabled = false;
  }
});

$('form-codigo').addEventListener('submit', async (ev) => {
  ev.preventDefault();
  if (estado.demonstracao) { texto('st-codigo', T.ROTULO_EXEMPLO); return; }
  const r = await criarChamada(supabaseAtual)('gestao_aceitar_convite', { p_codigo: $('codigo-convite').value.trim() });
  if (!r.ok) return tratar(r.tipo);
  texto('st-codigo', 'Convite aceito. Falta o consentimento. Ainda não há ficha compartilhada.');
  await conferir();
});
$('btn-consentir').addEventListener('click', async () => {
  if (estado.demonstracao) { texto('st-codigo', T.ROTULO_EXEMPLO); return; }
  const textoOk = T.textoConsentimento(dados && dados.empresaNome);
  const r = await criarChamada(supabaseAtual)('gestao_consentir', { p_vinculo: dados.vinculo, p_texto: textoOk, p_confirma: true });
  if (!r.ok) return tratar(r.tipo);
  texto('st-codigo', 'Consentimento registrado.');
  await conferir();
});
$('btn-revogar').addEventListener('click', async () => {
  if (estado.demonstracao) { texto('st-codigo', T.FRASE_REVOGAR); return; }
  const r = await criarChamada(supabaseAtual)('gestao_revogar_vinculo', { p_vinculo: dados.vinculo });
  if (!r.ok) return tratar(r.tipo);
  texto('st-codigo', T.FRASE_REVOGAR);
  await conferir();
});
$('btn-trocar').addEventListener('click', async () => {
  if (estado.demonstracao) { texto('st-aparelho', T.ROTULO_EXEMPLO); return; }
  const r = await criarChamada(supabaseAtual)('gestao_dispositivo_confirmar', { p_dispositivo: aparelhoLocal(), p_rotulo: 'Este navegador', p_confirma: true });
  if (!r.ok) return tratar(r.tipo);
  texto('st-aparelho', 'Este aparelho ficou ativo. O outro deixa de enviar até confirmar de novo.');
});

function prepararInstalacao() {
  const standalone = window.matchMedia && window.matchMedia('(display-mode: standalone)').matches;
  if (standalone) document.body.classList.add('gestao-instalada');
  const caixa = $('instalar-gestao');
  const botao = $('btn-instalar-gestao');
  if (standalone && caixa) caixa.classList.add('hidden');
  let pedido = null;
  window.addEventListener('beforeinstallprompt', (ev) => {
    ev.preventDefault();
    pedido = ev;
    if (botao) botao.classList.remove('hidden');
    if ($('btn-instalar-menu')) $('btn-instalar-menu').classList.remove('hidden');
  });
  async function instalarGestao() {
    if (!pedido) return;
    if (botao) botao.disabled = true;
    try { await pedido.prompt(); } catch (_) {}
    pedido = null;
    if (botao) botao.classList.add('hidden');
    if ($('btn-instalar-menu')) $('btn-instalar-menu').classList.add('hidden');
    if (botao) botao.disabled = false;
  }
  if (botao) botao.addEventListener('click', instalarGestao);
  if ($('btn-instalar-menu')) $('btn-instalar-menu').addEventListener('click', instalarGestao);
  if ('serviceWorker' in navigator && location.protocol !== 'file:') {
    navigator.serviceWorker.register('sw.js').catch(() => {});
  }
}

async function gerarCodigoPrestador(email) {
  if (estado.demonstracao) {
    codigoGerado = '123456';
    texto('st-convite', 'Exemplo local. Código de acesso: 123456. Copie e envie você mesmo.');
    return;
  }
  const r = await criarChamada(supabaseAtual)('gestao_gerar_codigo_acesso', { p_empresa: estado.empresaId, p_email: email });
  if (!r.ok) {
    if (r.tipo === 'sessao_expirada') return tratar(r.tipo);
    texto('st-convite', 'Não foi possível gerar o código agora.');
    return;
  }
  codigoGerado = r.data && r.data.codigo || '';
  const link = M.linkGestao(location.origin + location.pathname.replace(/gestao\.html$/, '').replace(/\/gestao\/?$/, '/'), M.slugDaPagina(location));
  texto('st-convite', 'Código de acesso: ' + codigoGerado + '. Vale 2 horas. Copie ou abra o WhatsApp. Nada foi enviado sozinho.');
  const acoes = $('st-convite');
  if (acoes && acoes.parentElement) {
    let caixa = $('acoes-codigo-prestador');
    if (!caixa) {
      caixa = document.createElement('div');
      caixa.id = 'acoes-codigo-prestador';
      caixa.className = 'actions';
      acoes.parentElement.appendChild(caixa);
    }
    caixa.replaceChildren();
    caixa.appendChild(botao('Copiar código', async () => {
      try { await navigator.clipboard.writeText(codigoGerado); texto('st-convite', 'Código copiado.'); }
      catch (_) { texto('st-convite', 'Código de acesso: ' + codigoGerado); }
    }));
    caixa.appendChild(botao('Enviar código no WhatsApp', () => {
      window.open(C.linkWhatsApp(link, email, codigoGerado), '_blank', 'noopener');
    }));
  }
}

function aplicarMarca(marca) {
  marcaAtual = marca || M.GENERICA;
  const branded = !marcaAtual.generica;
  document.body.classList.toggle('marca-empresa', branded);
  document.documentElement.style.setProperty('--gestao-pri', branded ? marcaAtual.cor : '#0f5c4a');
  const logo = $('marca-logo');
  const logoTopo = $('marca-logo-topo');
  if (logo) {
    if (branded && marcaAtual.logoUrl) {
      logo.src = marcaAtual.logoUrl;
      logo.alt = marcaAtual.nome;
      logo.classList.remove('hidden');
    } else {
      logo.classList.add('hidden');
    }
  }
  if (logoTopo) {
    if (branded && marcaAtual.logoUrl) {
      logoTopo.src = marcaAtual.logoUrl;
      logoTopo.alt = marcaAtual.nome;
      logoTopo.classList.remove('hidden');
    } else {
      logoTopo.classList.add('hidden');
    }
  }
  if ($('marca-empresa')) {
    texto('marca-empresa', branded ? marcaAtual.nome : '');
    $('marca-empresa').classList.toggle('hidden', !branded);
  }
  texto('marca-topo', branded ? marcaAtual.nome : 'Acompanhe os carros da empresa');
  document.title = branded ? marcaAtual.nome + ' · Folha Zero Gestão' : 'Folha Zero Gestao';
  const man = $('manifest-gestao');
  if (man && branded) {
    const inicio = './gestao.html?e=' + marcaAtual.slug;
    const blob = new Blob([JSON.stringify(M.manifesto(marcaAtual, inicio))], { type: 'application/manifest+json' });
    man.href = URL.createObjectURL(blob);
  }
}

async function carregarMarca() {
  const slug = M.slugDaPagina(window.location);
  if (!slug) { aplicarMarca(M.GENERICA); return; }
  const local = (location.hostname === '127.0.0.1' || location.hostname === 'localhost') ? M.marcaExemplo(slug) : null;
  const supabase = cliente();
  if (supabase) {
    try {
      const { data, error } = await supabase.rpc('gestao_marca_por_slug', { p_slug: slug });
      if (!error && data) { aplicarMarca(M.marcaPublica(Object.assign({ slug: slug }, data), FOLHA_ZERO_TESTE.url)); return; }
    } catch (_) {}
  }
  if (local) { aplicarMarca(M.marcaPublica(local, '')); return; }
  aplicarMarca(M.GENERICA);
}

prepararInstalacao();
carregarMarca().finally(() => { iniciar(); });
