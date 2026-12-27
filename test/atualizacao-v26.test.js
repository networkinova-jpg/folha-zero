const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const { JSDOM } = require('jsdom');

const raiz = path.join(__dirname, '..');

test('abrir a v26 com dados da v25 não regrava folhazero_v1', () => {
  const dados = {
    version: 2,
    entries: [{ id: 'c1', empresa: 'Concept Blindados', os: 'OS-1', veiculo: 'Onix', valor: 500, setor: 'Tapeçaria', situacao: 'Finalizado', dataInicio: '2026-11-03', dataTermino: '2026-11-03', pausas: [] }],
    quinzenas: { 'Concept Blindados|2026|11|1': 'Paga' },
    descontos: {},
    settings: { operador: 'Pessoa Real', setorOperador: 'Tapeçaria', lastBackup: null, valorPadrao: {}, aliquota: { 'Concept Blindados': 6 }, aliquotaUnica: 6 }
  };
  const bruto = JSON.stringify(dados);
  const html = fs.readFileSync(path.join(raiz, 'index.html'), 'utf8');
  const dom = new JSDOM(html, { url: 'http://127.0.0.1:8765/index.html', runScripts: 'outside-only', pretendToBeVisual: true });
  const w = dom.window;
  w.scrollTo = () => {};
  w.fetch = async () => { throw new Error('rede bloqueada'); };
  w.localStorage.setItem('folhazero_v1', bruto);
  w.eval(fs.readFileSync(path.join(raiz, 'persistencia.js'), 'utf8'));
  w.eval(fs.readFileSync(path.join(raiz, 'acesso.js'), 'utf8'));
  let src = fs.readFileSync(path.join(raiz, 'app.js'), 'utf8').replace(/const CONTADOR_URL = '[^']*';/, "const CONTADOR_URL = '';");
  src += '\n;globalThis.trialInfo = trialInfo;';
  w.eval(src);
  assert.equal(w.localStorage.getItem('folhazero_v1'), bruto);
  assert.equal(w.trialInfo(), null);
  assert.equal(html.includes('data-view="ajustes"'), false);
  assert.equal(html.includes('data-view="conta"'), true);
  assert.equal(html.includes('Avançado'), true);
  assert.equal(html.includes('Abrir Gestão'), true);
  assert.equal(html.includes('\u2014'), false);
  assert.equal(html.includes('cópia da conta'), false);
  assert.equal(html.includes('conta associada'), false);
  const sw = fs.readFileSync(path.join(raiz, 'sw.js'), 'utf8');
  assert.equal(sw.includes("const CACHE = 'folha-zero-v26e'"), true);
  assert.equal(html.includes('Instale a Gestão no celular'), true);
});
