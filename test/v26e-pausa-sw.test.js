const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const { JSDOM } = require('jsdom');
const sync = require('../gestao-sync.js');

const raiz = path.join(__dirname, '..');

function carregar(dados) {
  const html = fs.readFileSync(path.join(raiz, 'index.html'), 'utf8');
  const dom = new JSDOM(html, { url: 'http://127.0.0.1:8765/index.html', runScripts: 'outside-only', pretendToBeVisual: true });
  const w = dom.window;
  w.scrollTo = () => {};
  w.fetch = async () => { throw new Error('rede bloqueada'); };
  const bruto = JSON.stringify(dados);
  w.localStorage.setItem('folhazero_v1', bruto);
  w.eval(fs.readFileSync(path.join(raiz, 'persistencia.js'), 'utf8'));
  w.eval(fs.readFileSync(path.join(raiz, 'acesso.js'), 'utf8'));
  let src = fs.readFileSync(path.join(raiz, 'app.js'), 'utf8').replace(/const CONTADOR_URL = '[^']*';/, "const CONTADOR_URL = '';");
  src += '\n;globalThis.DB = DB; globalThis.duracaoUtil = duracaoUtil; globalThis.MOTIVOS_PAUSA = MOTIVOS_PAUSA; globalThis.pausar = pausar;';
  w.eval(src);
  return { w, bruto };
}

function documento(pausas) {
  return {
    version: 2,
    entries: [{
      id: 'c1', empresa: 'Concept Blindados', os: 'OS-1', veiculo: 'Onix', valor: 500,
      setor: 'Tapeçaria', situacao: 'Em processo', dataInicio: '2026-11-03', horaInicio: '08:00',
      dataTermino: null, horaTermino: null, pausas: pausas || [], updatedAt: 1
    }],
    quinzenas: {},
    descontos: {},
    settings: { operador: 'Pessoa Real', setorOperador: 'Tapeçaria', lastBackup: null, valorPadrao: {}, aliquota: {} }
  };
}

test('a pausa nova usa a lista fixa e não regrava motivo antigo', () => {
  const antigo = documento([{ motivo: 'cliente pediu', outro: true, inicio: '2026-11-03T10:00', fim: '2026-11-03T10:20' }]);
  const { w, bruto } = carregar(antigo);
  assert.deepEqual([...w.MOTIVOS_PAUSA], ['Almoço', 'Café', 'Falta de peça', 'Aguardando aprovação', 'Outro']);
  assert.equal(w.localStorage.getItem('folhazero_v1'), bruto);
  assert.equal(w.DB.entries[0].pausas[0].motivo, 'cliente pediu');
  const fonte = fs.readFileSync(path.join(raiz, 'app.js'), 'utf8');
  assert.equal(fonte.includes('Digite o motivo'), false);
  assert.equal(fonte.includes('Outro motivo'), false);
  assert.equal(fonte.includes('\u2014'), false);
});

test('Almoço e Café saem do tempo útil como o Almoço/café antigo', () => {
  const { w } = carregar(documento([]));
  const base = { dataInicio: '2026-11-03', horaInicio: '08:00', dataTermino: '2026-11-03', horaTermino: '14:00' };
  assert.equal(w.duracaoUtil(Object.assign({}, base, { pausas: [{ motivo: 'Almoço', inicio: '2026-11-03T12:00', fim: '2026-11-03T13:00' }] })).min, 300);
  assert.equal(w.duracaoUtil(Object.assign({}, base, { pausas: [{ motivo: 'Café', inicio: '2026-11-03T12:00', fim: '2026-11-03T13:00' }] })).min, 300);
  assert.equal(w.duracaoUtil(Object.assign({}, base, { pausas: [{ motivo: 'Almoço/café', inicio: '2026-11-03T12:00', fim: '2026-11-03T13:00' }] })).min, 300);
  assert.equal(w.duracaoUtil(Object.assign({}, base, { pausas: [{ motivo: 'Falta de peça', inicio: '2026-11-03T12:00', fim: '2026-11-03T13:00' }] })).min, 360);
});

test('a Gestão recebe só a categoria e o texto antigo vira Outro', () => {
  const local = {
    id: 'c1', os: 'OS-1', veiculo: 'Onix', setor: 'Tapeçaria', situacao: 'Em processo',
    dataInicio: '2026-11-03', horaInicio: '08:00', valor: 500, obs: 'nota',
    pausas: [
      { motivo: 'Almoço', inicio: '2026-11-03T12:00', fim: '2026-11-03T13:00' },
      { motivo: 'Café', inicio: '2026-11-03T15:00', fim: '2026-11-03T15:15' },
      { motivo: 'Falta de peça', inicio: '2026-11-03T09:00', fim: '2026-11-03T09:30' },
      { motivo: 'Aguardando aprovação', inicio: '2026-11-03T10:00', fim: '2026-11-03T10:10' },
      { motivo: 'Outro', inicio: '2026-11-03T11:00', fim: '2026-11-03T11:05' },
      { motivo: 'cliente pediu', outro: true, inicio: '2026-11-03T16:00', fim: '2026-11-03T16:20' },
      { motivo: 'Almoço/café', inicio: '2026-11-03T12:30', fim: '2026-11-03T12:40' },
      { motivo: 'Fim de expediente', inicio: '2026-11-03T18:00', fim: null }
    ]
  };
  const ficha = sync.fichaEnvio(local);
  assert.deepEqual(ficha.pausas.map((p) => p.motivo), [
    'Almoço/café', 'Almoço/café', 'Faltando peça', 'Aguardando aprovação', 'Outro', 'Outro', 'Almoço/café', 'Fim de expediente'
  ]);
  assert.equal(ficha.pausas[4].outro, true);
  assert.equal(ficha.pausas[5].outro, true);
  assert.equal(JSON.stringify(ficha).includes('cliente pediu'), false);
  assert.equal(JSON.stringify(ficha).includes('500'), false);
  assert.equal(local.pausas[5].motivo, 'cliente pediu');
});

test('o service worker só apaga caches folha-zero diferentes do atual', () => {
  const sw = fs.readFileSync(path.join(raiz, 'sw.js'), 'utf8');
  assert.equal(sw.includes("const CACHE = 'folha-zero-v29'"), true);
  assert.equal(sw.includes("k.startsWith('folha-zero-') && k !== CACHE"), true);
  assert.equal(sw.includes('keys.filter(k => k !== CACHE)'), false);
  const apagar = [];
  const keys = ['folha-zero-v26f', 'folha-zero-v26j', 'folha-zero-v29', 'outro-cache', 'workbox-precache'];
  keys.filter((k) => k.startsWith('folha-zero-') && k !== 'folha-zero-v29').forEach((k) => apagar.push(k));
  assert.deepEqual(apagar, ['folha-zero-v26f', 'folha-zero-v26j']);
});
