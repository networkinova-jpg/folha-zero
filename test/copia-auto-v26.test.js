const test = require('node:test');
const assert = require('node:assert/strict');
const conta = require('../copia-conta.js');

function memoria(inicial) {
  const dados = new Map(Object.entries(inicial || {}));
  return {
    getItem(chave) { return dados.has(chave) ? dados.get(chave) : null; },
    setItem(chave, valor) { dados.set(chave, String(valor)); },
    removeItem(chave) { dados.delete(chave); }
  };
}

const local = {
  version: 2,
  entries: [{ id: 'c1', os: 'OS-1', valor: 10 }],
  quinzenas: {},
  descontos: {},
  settings: { operador: 'Pessoa' }
};

test('a associação automática não altera folhazero_v1 e recusa cópia de outra origem', () => {
  const bruto = JSON.stringify(local);
  const storage = memoria({ folhazero_v1: bruto });
  const vazia = conta.associarSeSeguro(storage, 'conta-a', { ok: true, vazio: true });
  assert.equal(vazia.ok, true);
  assert.equal(storage.getItem('folhazero_v1'), bruto);

  const outra = memoria({ folhazero_v1: bruto });
  const recusa = conta.associarSeSeguro(outra, 'conta-a', {
    ok: true,
    vazio: false,
    revisao: 3,
    documento: { version: 2, entries: [{ id: 'outro', os: 'OS-9' }], quinzenas: {}, descontos: {}, settings: {} }
  });
  assert.equal(recusa.ok, false);
  assert.equal(recusa.motivo, 'outra_origem');
  assert.equal(outra.getItem('folhazero_v1'), bruto);
  assert.equal(outra.getItem(conta.VINCULO), null);

  const mesma = memoria({ folhazero_v1: bruto });
  const igual = conta.associarSeSeguro(mesma, 'conta-a', { ok: true, vazio: false, revisao: 1, documento: local });
  assert.equal(igual.ok, true);
  assert.equal(mesma.getItem('folhazero_v1'), bruto);
});
