const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
require('../gestao-producao-logica.js');
const tela = require('../gestao-tela.js');
const logica = require('../gestao-producao-logica.js');
const sync = require('../gestao-sync.js');

const raiz = path.join(__dirname, '..');

function memoria(inicial) {
  const dados = new Map(Object.entries(inicial || {}));
  return {
    getItem(chave) { return dados.has(chave) ? dados.get(chave) : null; },
    setItem(chave, valor) { dados.set(chave, String(valor)); },
    removeItem(chave) { dados.delete(chave); }
  };
}

test('carros no formato do banco, antigos e novos, entram nos indicadores', () => {
  const agora = '2026-12-27T18:00';
  const carros = [];
  for (let i = 1; i <= 93; i += 1) {
    carros.push({
      os: String(260000 + i),
      veiculo: i % 2 ? 'Tiguan' : 'Creta',
      setor: 'Tapeçaria',
      situacao: 'Finalizado',
      data_inicio: '2026-10-19',
      hora_inicio: i % 5 === 0 ? '08:00' : null,
      data_termino: '2026-10-20',
      hora_termino: i % 5 === 0 ? '12:00' : null,
      prestador_email: 'prestador@example.invalid',
      prestador_nome: 'Sem nome',
      equipe_id: 'equipe-inova',
      pausas: []
    });
  }
  carros.push({
    os: 'TESTE-1',
    veiculo: 'Carro teste',
    setor: 'Tapeçaria',
    situacao: 'Em processo',
    data_inicio: '2026-12-27',
    hora_inicio: '09:00',
    data_termino: null,
    hora_termino: null,
    prestador_email: 'prestador@example.invalid',
    prestador_nome: 'Sem nome',
    equipe_id: 'equipe-inova',
    pausas: []
  });
  const painel = tela.montarPainel({
    carros: carros,
    inicio: '2000-01-01',
    fim: '2100-12-31',
    agora: agora,
    sla: logica.SETORES.map((setor) => ({ setor: setor, prazoHoras: 8 })),
    equipes: [{ id: 'equipe-inova', nome: 'Inova', status: 'ativa' }],
    vinculos: [{ vinculo: 'v1', email: 'prestador@example.invalid', nome: 'Sem nome', equipe_id: 'equipe-inova', status: 'ativo' }]
  }, {});
  assert.equal(painel.ativos, 1);
  assert.equal(painel.concluidos, 93);
  const tape = painel.porSetor.find((item) => item.setor === 'Tapeçaria');
  assert.equal(tape.andamento, 1);
  assert.equal(tape.finalizados, 93);
  assert.equal(painel.emAndamento.length, 1);
  assert.equal(painel.emAndamento[0].os, 'TESTE-1');
  assert.equal(painel.pessoasPorSetor.Tapeçaria[0], 'prestador@example.invalid');
  assert.equal(painel.vinculos[0].nome, 'prestador@example.invalid');
  const soPrestador = tela.montarPainel({
    carros: carros,
    inicio: '2000-01-01',
    fim: '2100-12-31',
    agora: agora,
    sla: []
  }, { prestador: 'prestador@example.invalid' });
  assert.equal(soPrestador.concluidos, 93);
  const antigo = painel.os.find((item) => item.os === '260001');
  assert.equal(antigo.slaTexto, 'Horário não informado');
  assert.equal(String(antigo.slaTexto).includes('Sem hora para'), false);
  assert.equal(painel.os[0].recencia >= painel.os[painel.os.length - 1].recencia, true);
});

test('gargalo do dia fica vazio quando não há carro parado', () => {
  const resultado = logica.indicadores({
    inicio: '2026-12-01',
    fim: '2026-12-31',
    agora: '2026-12-27T18:00',
    sla: [],
    carros: []
  });
  assert.equal(resultado.inicio.setorMaisParado, '');
  const painel = tela.montarPainel({
    carros: [],
    inicio: '2026-12-01',
    fim: '2026-12-31',
    agora: '2026-12-27T18:00',
    sla: []
  }, {});
  assert.equal(painel.gargaloDia, '');
});

test('nome do prestador cai no e-mail e o convite aceito não duplica o vínculo', () => {
  assert.equal(tela.nomePrestador({ prestador_nome: 'Sem nome', prestador_email: 'ana@example.invalid' }), 'ana@example.invalid');
  assert.equal(tela.nomePrestador({ nome: 'Ana', email: 'ana@example.invalid' }), 'Ana');
  const painel = tela.montarPainel({
    carros: [],
    inicio: '2026-11-01',
    fim: '2026-11-30',
    agora: '2026-11-23T18:00',
    sla: [],
    vinculos: [
      { email: 'ana@example.invalid', nome: 'Sem nome', status: 'ativo' },
      { email: 'ana@example.invalid', nome: 'Ana', status: 'ativo' }
    ],
    convites: [
      { email: 'ana@example.invalid', status: 'aceito', codigo: 'abc' },
      { email: 'novo@example.invalid', status: 'rascunho', codigo: 'xyz' }
    ]
  }, {});
  assert.equal(painel.vinculos.length, 1);
  assert.equal(painel.vinculos[0].nome, 'Ana');
  assert.equal(painel.convites.length, 1);
  assert.equal(painel.convites[0].email, 'novo@example.invalid');
});

test('retirada explícita entra na fila e não mexe em folhazero_v1', () => {
  const storage = memoria({ folhazero_v1: '{"version":2,"entries":[{"id":"c1"}]}' });
  const bruto = storage.getItem('folhazero_v1');
  sync.marcar(storage, 'c1', false);
  sync.enfileirarRetirada(storage, 'c1', 'emp-a');
  assert.deepEqual(sync.retiradas(storage), ['c1']);
  assert.deepEqual(sync.retiradasDetalhe(storage), [{ id: 'c1', empresa: 'emp-a' }]);
  assert.deepEqual(sync.fila(storage), []);
  sync.tirarRetirada(storage, 'c1', 'emp-b');
  assert.deepEqual(sync.retiradas(storage), ['c1']);
  sync.tirarRetirada(storage, 'c1', 'emp-a');
  assert.deepEqual(sync.retiradas(storage), []);
  storage.setItem('folhazero_gestao_retiradas', '["c-legado"]');
  assert.deepEqual(sync.retiradas(storage), ['c-legado']);
  assert.deepEqual(sync.retiradasDetalhe(storage), [{ id: 'c-legado', empresa: '' }]);
  assert.equal(storage.getItem('folhazero_v1'), bruto);
});

test('o recorte recente mantém carro aberto antigo e esconde finalizado antigo', () => {
  const aberto = { os: 'A', situacao: 'Em processo', dataInicio: '2026-01-10', dataTermino: '' };
  const antigo = { os: 'B', situacao: 'Finalizado', dataInicio: '2026-01-10', dataTermino: '2026-01-11' };
  const recente = { os: 'C', situacao: 'Finalizado', dataInicio: '2026-12-20', dataTermino: '2026-12-20' };
  assert.equal(tela.noRecorte(aberto, 'recente', '2026-12-27T18:00'), true);
  assert.equal(tela.noRecorte(antigo, 'recente', '2026-12-27T18:00'), false);
  assert.equal(tela.noRecorte(recente, 'recente', '2026-12-27T18:00'), true);
  assert.equal(tela.noRecorte({ os: 'D', situacao: 'Finalizado', dataInicio: '2026-12-20', dataTermino: '2027-01-10' }, 'recente', '2026-12-27T18:00'), true);
  assert.equal(tela.noRecorte(antigo, 'tudo', '2026-12-27T18:00'), true);
  const painel = tela.montarPainel({
    carros: [aberto, antigo, recente],
    periodo: 'recente',
    inicio: '2000-01-01',
    fim: '2100-12-31',
    agora: '2026-12-27T18:00',
    sla: []
  }, {});
  assert.equal(painel.ativos, 1);
  assert.equal(painel.emAndamento.length, 1);
  assert.equal(painel.concluidos, 1);
});

test('carro encerrado sem término não entra em andamento', () => {
  const painel = tela.montarPainel({
    carros: [
      { os: 'ENC-1', veiculo: 'Onix', setor: 'Tapeçaria', situacao: 'Em processo', data_inicio: '2026-12-20', data_termino: null, status: 'encerrado', prestador_email: 'ana@example.invalid', prestador_nome: 'Ana', pausas: [] },
      { os: 'ABERTO', veiculo: 'Gol', setor: 'Tapeçaria', situacao: 'Em processo', data_inicio: '2026-12-21', data_termino: null, status: 'ativo', prestador_email: 'ana@example.invalid', prestador_nome: 'Ana', pausas: [] }
    ],
    periodo: 'tudo',
    inicio: '2000-01-01',
    fim: '2100-12-31',
    agora: '2026-12-27T18:00',
    sla: []
  }, {});
  assert.equal(painel.ativos, 1);
  assert.equal(painel.emAndamento.length, 1);
  assert.equal(painel.emAndamento[0].os, 'ABERTO');
  assert.equal(tela.carroAberto({ status: 'encerrado', situacao: 'Em processo', dataTermino: '' }), false);
});

test('a página nova mostra andamento, tabelas, equipes e exclusão visível', () => {
  const html = fs.readFileSync(path.join(raiz, 'gestao.html'), 'utf8');
  const pagina = fs.readFileSync(path.join(raiz, 'gestao-producao.js'), 'utf8');
  const app = fs.readFileSync(path.join(raiz, 'app.js'), 'utf8');
  const index = fs.readFileSync(path.join(raiz, 'index.html'), 'utf8');
  const conta = fs.readFileSync(path.join(raiz, 'oficial-conta.js'), 'utf8');
  const admin = fs.readFileSync(path.join(raiz, 'admin.html'), 'utf8');
  const painel = fs.readFileSync(path.join(raiz, 'admin-painel.js'), 'utf8');
  const sw = fs.readFileSync(path.join(raiz, 'sw.js'), 'utf8');
  assert.equal(html.includes('Carros em andamento'), true);
  assert.equal(html.includes('ux-menu-topo'), true);
  assert.equal(pagina.includes('Ajustar prazo de'), true);
  assert.equal(html.includes('chip-atualizado'), true);
  assert.equal(html.includes('+ Nova equipe'), true);
  assert.equal(html.includes('Você recebeu um convite de gestor') || pagina.includes('Você recebeu um convite de gestor'), true);
  assert.equal(pagina.includes('Atualizado às'), true);
  assert.equal(pagina.includes('30000'), true);
  assert.equal(pagina.includes("chave: 'recente'"), true);
  assert.equal(pagina.includes('Mover para equipe'), true);
  assert.equal(pagina.includes('Nenhum setor parado agora'), true);
  assert.equal(index.includes('btn-excluir-edicao'), true);
  assert.equal(app.includes('folha-carro-excluido'), true);
  assert.equal(conta.includes('carros enviados'), true);
  assert.equal(conta.includes('gestao_retirar_carro'), true);
  assert.equal(conta.includes('troca_pendente'), true);
  assert.equal(admin.includes('Toque para ver a lista'), true);
  assert.equal(painel.includes('painel_editar_empresa'), true);
  assert.equal(painel.includes('painel_arquivar_empresa'), true);
  assert.equal(painel.includes("p_status: 'revogado'"), true);
  assert.equal(painel.includes('Arquivar a empresa'), true);
  assert.equal(pagina.includes('Em andamento e 90 dias'), true);
  assert.equal(conta.includes('filaPendente'), true);
  assert.equal(conta.includes('falhouEnvio'), true);
  assert.equal(conta.includes('ficha_encerrada'), true);
  assert.equal(conta.includes('Alguns carros não foram sincronizados'), true);
  assert.equal(conta.includes('filaPendente = true'), true);
  assert.equal(conta.includes('retiradasDetalhe'), true);
  assert.equal(conta.includes("posicao.status === 'pendente_consentimento' && posicao.empresa_status === 'arquivada'"), true);
  assert.equal(painel.includes("tipo === 'entrada'"), true);
  assert.equal(painel.includes('Não foi possível criar o convite agora.'), true);
  assert.equal(admin.includes('Empresas arquivadas'), true);
  assert.equal(painel.includes('Convite em rascunho. Código:'), false);
  assert.equal(sw.includes("const CACHE = 'folha-zero-v26j'"), true);
  assert.equal(html.includes('Copie o código e mande você mesmo'), false);
  assert.equal(html.includes('Convide pelo e-mail que o prestador usa no app'), true);
  assert.equal(conta.includes('Sair desta empresa'), true);
  assert.equal(conta.includes('empresa_status'), true);
  assert.equal(painel.includes('fraseFalhaPainel'), true);
  assert.equal(painel.includes('5000'), true);
  assert.equal(html.includes('\u2014'), false);
  assert.equal(pagina.includes('\u2014'), false);
  assert.equal(conta.includes('\u2014'), false);
  assert.equal(app.includes('localStorage.removeItem(\'folhazero_v1\')'), false);
});
