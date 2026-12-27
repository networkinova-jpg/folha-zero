const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const { JSDOM } = require('jsdom');

const raiz = path.join(__dirname, '..');

function carro(parcial) {
  return Object.assign({
    id: 'c1', empresa: 'Concept Blindados', setor: 'Tapeçaria', os: 'OS-1', veiculo: 'Onix',
    valor: 500, ajudante: 0, obs: 'nota', dataInicio: '2026-11-03', horaInicio: '08:00',
    dataTermino: '2026-11-03', horaTermino: '12:00', situacao: 'Finalizado', pausas: [], updatedAt: 1
  }, parcial);
}

function documento(aliquota) {
  return {
    version: 2,
    entries: [
      carro({ id: 'a', empresa: 'Concept Blindados', valor: 500 }),
      carro({ id: 'b', empresa: 'VRZ Blindados', os: 'OS-2', valor: 400 })
    ],
    quinzenas: { 'Concept Blindados|2026|11|1': 'Paga', 'VRZ Blindados|2026|11|1': 'Entregue' },
    descontos: {},
    settings: { operador: 'Pessoa Real', setorOperador: 'Tapeçaria', lastBackup: null, valorPadrao: {}, aliquota: aliquota }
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
  src += '\n;globalThis.DB = DB; globalThis.renderFolha = renderFolha; globalThis.trialInfo = trialInfo;';
  w.eval(src);
  return { w, bruto };
}

function folha(w, empresa) {
  w.document.getElementById('fo-empresa').value = empresa;
  w.document.getElementById('fo-mes').value = '11';
  w.document.getElementById('fo-ano').value = '2026';
  w.document.getElementById('fo-q').value = '1';
  w.renderFolha();
  return w.document.getElementById('fo-money').textContent.replace(/\s+/g, ' ').trim();
}

test('v24 para v25 não regrava na abertura e a folha segue igual com uma alíquota', () => {
  const dados = documento({ 'Concept Blindados': 6, 'VRZ Blindados': 6 });
  const { w, bruto } = carregar(dados);
  assert.equal(w.localStorage.getItem('folhazero_v1'), bruto);
  assert.equal(w.trialInfo(), null);
  assert.equal(w.DB.settings.aliquotaUnica, 6);
  assert.equal(w.DB.settings.aliquota['Concept Blindados'], 6);
  const concept = folha(w, 'Concept Blindados');
  const vrz = folha(w, 'VRZ Blindados');
  assert.match(concept, /imposto 6%/);
  assert.equal(w.localStorage.getItem('folhazero_v1'), bruto);
  w.document.getElementById('s-operador').value = 'Pessoa Real';
  w.document.getElementById('btn-salvar-op').click();
  const depois = JSON.parse(w.localStorage.getItem('folhazero_v1'));
  assert.equal(depois.entries.length, 2);
  assert.equal(depois.entries[0].valor, 500);
  assert.equal(depois.quinzenas['Concept Blindados|2026|11|1'], 'Paga');
  assert.equal(depois.settings.aliquota['VRZ Blindados'], 6);
  assert.equal(depois.settings.aliquotaUnica, 6);
  assert.equal(depois.settings.aliquotaHistorico['Concept Blindados'], 6);
  assert.equal(folha(w, 'Concept Blindados'), concept);
  assert.equal(folha(w, 'VRZ Blindados'), vrz);
});

test('alíquotas diferentes ficam no histórico e a mais usada vira a única', () => {
  const dados = documento({ 'Concept Blindados': 6, 'VRZ Blindados': 6, 'Carbon Blindados': 4 });
  const { w, bruto } = carregar(dados);
  assert.equal(w.localStorage.getItem('folhazero_v1'), bruto);
  assert.equal(w.DB.settings.aliquotaUnica, 6);
  assert.equal(w.DB.settings.aliquotaHistorico['Carbon Blindados'], 4);
  assert.equal(w.DB.entries.length, 2);
});
