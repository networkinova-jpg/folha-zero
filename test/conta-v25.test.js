const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const Sync = require('../gestao-sync.js');

const raiz = path.join(__dirname, '..');

test('a aba Conta guarda impostos e o funil da equipe, sem aba Impostos', () => {
  const index = fs.readFileSync(path.join(raiz, 'index.html'), 'utf8');
  assert.equal(index.includes('data-view="impostos"'), false);
  assert.equal(index.includes('data-view="ajustes"'), false);
  assert.equal(index.includes('id="view-impostos"'), false);
  assert.equal(index.includes('id="s-aliquota-unica"'), true);
  assert.equal(index.includes('Participar de uma equipe'), true);
  assert.equal(index.includes('Carros da empresa'), false);
  assert.equal(index.includes('Mais opções'), true);
  assert.equal(index.includes('\u2014'), false);
  assert.equal(index.includes('\u2013'), false);
});

test('carro novo entra no compartilhamento e o desmarque fica gravado', () => {
  const mem = {};
  const storage = {
    getItem: (k) => (k in mem ? mem[k] : null),
    setItem: (k, v) => { mem[k] = String(v); }
  };
  Sync.definirPadrao(storage, true);
  Sync.compartilharNovos(storage, [{ id: 'c1' }, { id: 'c2' }]);
  assert.deepEqual(Sync.idsCompartilhados(storage, [{ id: 'c1' }, { id: 'c2' }]), ['c1', 'c2']);
  Sync.marcar(storage, 'c2', false);
  Sync.compartilharNovos(storage, [{ id: 'c1' }, { id: 'c2' }, { id: 'c3' }]);
  assert.deepEqual(Sync.idsCompartilhados(storage, [{ id: 'c1' }, { id: 'c2' }, { id: 'c3' }]), ['c1', 'c3']);
});
