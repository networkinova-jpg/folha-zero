const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const conta = require('../copia-conta.js');

function memoria(inicial) {
  const dados = new Map(Object.entries(inicial || {}));
  return {
    getItem(chave) { return dados.has(chave) ? dados.get(chave) : null; },
    setItem(chave, valor) { dados.set(chave, String(valor)); },
    removeItem(chave) { dados.delete(chave); }
  };
}

function documento(ids) {
  return {
    version: 2,
    entries: ids.map((id) => ({ id, os: id, veiculo: 'Carro', valor: 10 })),
    quinzenas: {},
    descontos: {},
    settings: { operador: 'Pessoa' }
  };
}

function servidorSeguro() {
  const estado = { revisao: null, documento: null, soltar: null };
  const cliente = {
    from() {
      return { select() { return { limit() {
        if (estado.revisao == null) return Promise.resolve({ data: [], error: null });
        return Promise.resolve({ data: [{ revisao: estado.revisao, documento: estado.documento }], error: null });
      } }; } };
    },
    rpc(_nome, args) {
      const seguir = () => {
        estado.revisao = (estado.revisao || 0) + 1;
        estado.documento = JSON.parse(JSON.stringify(args.p_documento));
        return { data: estado.revisao, error: null };
      };
      if (!estado.soltar) {
        return new Promise((resolve) => {
          estado.soltar = () => resolve(seguir());
        });
      }
      return Promise.resolve(seguir());
    }
  };
  return { estado, cliente };
}

test('salvar um carro durante o envio não apaga o carro novo', async () => {
  const storage = memoria();
  storage.setItem(conta.KEY, JSON.stringify(documento(['c1'])));
  conta.associar(storage, 'conta-a', true, false);
  conta.anotarMudanca(storage, 'conta-a');
  const { estado, cliente } = servidorSeguro();
  const envio = conta.rodarFila(cliente, storage, { uid: 'conta-a', origemOk: true, online: true, agora: 100000, manual: true });
  await new Promise((resolve) => setTimeout(resolve, 20));
  const comNovo = documento(['c1', 'c41']);
  storage.setItem(conta.KEY, JSON.stringify(comNovo));
  conta.anotarMudanca(storage, 'conta-a');
  estado.soltar();
  await envio;
  const local = JSON.parse(storage.getItem(conta.KEY));
  assert.equal(local.entries.some((item) => item.id === 'c41'), true);
  assert.equal(storage.getItem(conta.KEY), JSON.stringify(comNovo));
  const pagina = fs.readFileSync(path.join(__dirname, '..', 'copia-conta-pagina.js'), 'utf8');
  const enviar = pagina.slice(pagina.indexOf('async function enviar'), pagina.indexOf('async function ligarSeSeguro'));
  assert.equal(enviar.includes('setItem(C.KEY'), false);
  assert.equal(enviar.includes('removeItem(C.KEY'), false);
  assert.equal(enviar.includes('anotarMudanca'), true);
});

test('ao abrir, o backup pendente volta a ser enviado', async () => {
  const storage = memoria();
  storage.setItem(conta.KEY, JSON.stringify(documento(['c1'])));
  conta.associar(storage, 'conta-a', true, false);
  conta.anotarMudanca(storage, 'conta-a');
  assert.equal(conta.lerFila(storage, 'conta-a').estado, 'pendente');
  const pagina = fs.readFileSync(path.join(__dirname, '..', 'copia-conta-pagina.js'), 'utf8');
  const abrir = pagina.slice(pagina.indexOf('async function ligarSeSeguro'));
  assert.equal(abrir.includes('retomarFila'), true);
  assert.equal(abrir.includes("enviar(copia.vazio ? true : 'abertura')"), true);
  const { estado, cliente } = servidorSeguro();
  estado.soltar = () => {};
  const envio = await conta.rodarFila(cliente, storage, {
    uid: 'conta-a', origemOk: true, online: true, agora: 200000, abertura: true
  });
  assert.equal(envio.enviou, true);
  assert.equal(estado.documento.entries[0].id, 'c1');
  assert.equal(conta.lerFila(storage, 'conta-a').estado, 'enviado');
});

test('envio preso em enviando volta para pendente e tenta de novo', async () => {
  const storage = memoria();
  storage.setItem(conta.KEY, JSON.stringify(documento(['c1'])));
  conta.associar(storage, 'conta-a', true, false);
  const fila = conta.lerFila(storage, 'conta-a');
  fila.estado = 'enviando';
  fila.ultimaTentativa = 1000;
  const todas = {};
  todas['conta-a'] = fila;
  storage.setItem(conta.FILA, JSON.stringify(todas));
  const recente = conta.retomarFila(storage, 'conta-a', { agora: 1000 + 30000 });
  assert.equal(recente.estado, 'enviando');
  const preso = conta.retomarFila(storage, 'conta-a', { agora: 1000 + conta.ENVIO_PRESO_MS });
  assert.equal(preso.estado, 'pendente');
  const aberto = conta.lerFila(storage, 'conta-a');
  aberto.estado = 'enviando';
  aberto.ultimaTentativa = Date.now();
  const mapa = {};
  mapa['conta-a'] = aberto;
  storage.setItem(conta.FILA, JSON.stringify(mapa));
  assert.equal(conta.retomarFila(storage, 'conta-a', { abertura: true }).estado, 'pendente');
  const { estado, cliente } = servidorSeguro();
  estado.soltar = () => {};
  const envio = await conta.rodarFila(cliente, storage, {
    uid: 'conta-a', origemOk: true, online: true, agora: Date.now(), retomada: true
  });
  assert.equal(envio.enviou, true);
  assert.equal(conta.textoEstado({ estado: 'pendente' }).includes('pendente') || conta.textoEstado({ estado: 'pendente' }).includes('ainda vai sair'), true);
  assert.equal(conta.textoEstado({ estado: 'erro' }).includes('não concluiu'), true);
  const pagina = fs.readFileSync(path.join(__dirname, '..', 'copia-conta-pagina.js'), 'utf8');
  assert.equal(pagina.includes('Backup pendente'), true);
  assert.equal(pagina.includes("fila.estado === 'erro'"), true);
});
