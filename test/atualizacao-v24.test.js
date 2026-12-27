const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const { JSDOM } = require('jsdom');
const sync = require('../gestao-sync.js');
const licenca = require('../licenca-oficial.js');

const raiz = path.join(__dirname, '..');

function carro(parcial) {
  return Object.assign({
    id: 'c1', empresa: 'Concept Blindados', setor: 'Tapeçaria', os: 'OS-1', veiculo: 'Onix',
    valor: 510, ajudante: 40, obs: 'nota pessoal', dataInicio: '2026-11-03', horaInicio: '08:00',
    dataTermino: '2026-11-03', horaTermino: '17:00', situacao: 'Finalizado',
    pausas: [{ motivo: 'Fim de expediente', inicio: '2026-11-03T12:00', fim: '2026-11-03T13:00' }],
    updatedAt: 10
  }, parcial);
}

function documentoV23() {
  return {
    version: 2,
    entries: [
      carro({ id: 'a', empresa: 'Concept Blindados', setor: 'Tapeçaria', os: 'OS-10', valor: 510 }),
      carro({ id: 'b', empresa: 'VRZ Blindados', setor: 'Vidro', os: 'OS-20', veiculo: 'HB20', valor: 480, ajudante: null, dataInicio: '2026-11-18', dataTermino: '2026-11-18', horaTermino: '16:00' }),
      carro({ id: 'c', empresa: 'Carbon Blindados', setor: 'Montagem', os: 'OS-30', veiculo: 'Civic', valor: 620, dataInicio: '2026-11-04', dataTermino: '', horaTermino: null, situacao: 'Em processo', pausas: [] }),
      carro({ id: 'd', empresa: 'Bullet Blindados', setor: 'Desmontagem', os: 'OS-40', veiculo: 'Corolla', valor: 390, dataInicio: '2026-10-20', dataTermino: '2026-10-20' }),
      carro({ id: 'e', empresa: 'Collet Blindados', setor: 'Manta', os: 'OS-50', veiculo: 'Compass', valor: 700, dataInicio: '2026-11-12', dataTermino: '2026-11-12' })
    ],
    quinzenas: {
      'Concept Blindados|2026|11|1': 'Paga',
      'VRZ Blindados|2026|11|2': 'Entregue',
      'Carbon Blindados|2026|11|1': 'Assinada',
      'Bullet Blindados|2026|10|2': 'Aberta'
    },
    descontos: { 'Concept Blindados|2026|11|1': 25 },
    settings: {
      operador: 'Pessoa Real', setorOperador: 'Tapeçaria', lastBackup: null,
      valorPadrao: { 'Concept Blindados': 510, 'VRZ Blindados': 480 },
      aliquota: { 'Concept Blindados': 6 }
    }
  };
}

function carregar(dados) {
  const html = fs.readFileSync(path.join(raiz, 'index.html'), 'utf8');
  const dom = new JSDOM(html, { url: 'http://127.0.0.1:8765/index.html', runScripts: 'outside-only', pretendToBeVisual: true });
  const w = dom.window;
  w.fetch = async () => { throw new Error('rede bloqueada'); };
  const bruto = JSON.stringify(dados);
  w.localStorage.setItem('folhazero_v1', bruto);
  w.eval(fs.readFileSync(path.join(raiz, 'persistencia.js'), 'utf8'));
  w.eval(fs.readFileSync(path.join(raiz, 'acesso.js'), 'utf8'));
  let src = fs.readFileSync(path.join(raiz, 'app.js'), 'utf8').replace(/const CONTADOR_URL = '[^']*';/, "const CONTADOR_URL = '';");
  src += '\n;globalThis.DB = DB; globalThis.renderFolha = renderFolha; globalThis.duracaoUtil = duracaoUtil; globalThis.trialInfo = trialInfo;';
  w.eval(src);
  return { w, bruto };
}

function folha(w, empresa, mes, q) {
  w.document.getElementById('fo-empresa').value = empresa;
  w.document.getElementById('fo-mes').value = String(mes);
  w.document.getElementById('fo-ano').value = '2026';
  w.document.getElementById('fo-q').value = String(q);
  w.renderFolha();
  return w.document.getElementById('fo-money').textContent.replace(/\s+/g, ' ').trim();
}

test('abrir a v24 não regrava nem apaga o documento da v23', () => {
  const dados = documentoV23();
  const { w, bruto } = carregar(dados);
  assert.equal(w.localStorage.getItem('folhazero_v1'), bruto);
  assert.equal(w.DB.entries.length, 5);
  assert.equal(w.trialInfo(), null);
  const concept = folha(w, 'Concept Blindados', 11, 1);
  const vrz = folha(w, 'VRZ Blindados', 11, 2);
  assert.equal(w.localStorage.getItem('folhazero_v1'), bruto);
  w.document.getElementById('s-operador').value = 'Pessoa Real';
  w.document.getElementById('s-operador').value = 'Pessoa Real';
  w.document.getElementById('btn-salvar-op').click();
  const depois = JSON.parse(w.localStorage.getItem('folhazero_v1'));
  assert.equal(depois.entries.length, 5);
  ['a', 'b', 'c', 'd', 'e'].forEach((id) => assert.equal(depois.entries.some((e) => e.id === id), true, id));
  assert.equal(depois.entries.find((e) => e.id === 'a').valor, 510);
  assert.equal(depois.entries.find((e) => e.id === 'a').obs, 'nota pessoal');
  assert.equal(depois.entries.find((e) => e.id === 'b').empresa, 'VRZ Blindados');
  assert.equal(depois.quinzenas['Concept Blindados|2026|11|1'], 'Paga');
  assert.equal(depois.quinzenas['VRZ Blindados|2026|11|2'], 'Entregue');
  assert.equal(depois.quinzenas['Carbon Blindados|2026|11|1'], 'Assinada');
  assert.equal(depois.descontos['Concept Blindados|2026|11|1'], 25);
  assert.equal(depois.settings.valorPadrao['Concept Blindados'], 510);
  assert.equal(depois.settings.aliquota['Concept Blindados'], 6);
  assert.equal(folha(w, 'Concept Blindados', 11, 1), concept);
  assert.equal(folha(w, 'VRZ Blindados', 11, 2), vrz);
  assert.equal(w.localStorage.getItem('folhazero_v1').includes('OS-10'), true);
});

test('almoço sai do tempo útil e a ficha da gestão não leva valor', () => {
  const { w } = carregar(documentoV23());
  const util = w.duracaoUtil({
    dataInicio: '2026-11-03', horaInicio: '08:00', dataTermino: '2026-11-03', horaTermino: '14:00',
    pausas: [{ motivo: 'Almoço/café', inicio: '2026-11-03T12:00', fim: '2026-11-03T13:00' }]
  });
  assert.equal(util.min, 300);
  const ficha = sync.fichaEnvio(documentoV23().entries[0]);
  assert.equal(ficha.os, 'OS-10');
  assert.equal(Object.prototype.hasOwnProperty.call(ficha, 'valor'), false);
  assert.equal(JSON.stringify(ficha).includes('510'), false);
  assert.equal(JSON.stringify(ficha).includes('nota pessoal'), false);
  const storage = {
    dados: { folhazero_v1: 'intacto' },
    getItem(k) { return this.dados[k] == null ? null : this.dados[k]; },
    setItem(k, v) { this.dados[k] = String(v); }
  };
  sync.enfileirar(storage, ['a']);
  sync.enfileirar(storage, ['a', 'b']);
  assert.deepEqual(sync.fila(storage), ['a', 'b']);
  assert.equal(storage.getItem('folhazero_v1'), 'intacto');
  assert.equal(licenca.CHAVE, 'folhazero_licenca');
  assert.equal(licenca.decidir({ sessao: null }).bloqueiaNovo, false);
});
