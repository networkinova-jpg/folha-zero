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

function documento(ids, extra) {
  return Object.assign({
    version: 2,
    entries: ids.map((id) => ({ id, os: id, veiculo: 'Carro', valor: 10 })),
    quinzenas: {},
    descontos: {},
    settings: { operador: 'Pessoa' }
  }, extra || {});
}

function gravarFila(storage, uid, fila) {
  const todas = {};
  todas[uid] = fila;
  storage.setItem(conta.FILA, JSON.stringify(todas));
}

function servidor(inicial) {
  const estado = Object.assign({ revisao: null, documento: null, rpcs: 0, modo: 'normal' }, inicial);
  function aplicar(args) {
    const esperado = args.p_revisao_esperada;
    if (estado.revisao == null) {
      if (esperado != null) return Promise.resolve({ error: { code: '23514', message: 'revisao_divergente' } });
      estado.revisao = 1;
    } else if (esperado !== estado.revisao) {
      return Promise.resolve({ error: { code: '23514', message: 'revisao_divergente' } });
    } else {
      estado.revisao += 1;
    }
    estado.documento = JSON.parse(JSON.stringify(args.p_documento));
    if (estado.modo === 'perder-depois') throw new Error('sem resposta');
    return Promise.resolve({ data: estado.revisao, error: null });
  }
  const cliente = {
    from() {
      return { select() { return { limit() {
        if (estado.revisao == null) return Promise.resolve({ data: [], error: null });
        return Promise.resolve({ data: [{ revisao: estado.revisao, documento: estado.documento }], error: null });
      } }; } };
    },
    rpc(_nome, args) {
      estado.rpcs += 1;
      return aplicar(args);
    }
  };
  return { estado, cliente };
}

test('ao abrir e depois de salvar, o backup ambíguo é conferido de novo', async () => {
  const storage = memoria();
  const local = documento(['c1']);
  storage.setItem(conta.KEY, JSON.stringify(local));
  conta.associar(storage, 'conta-a', true, false);
  conta.gravarBase(storage, 'conta-a', 1);
  const fila = conta.lerFila(storage, 'conta-a');
  fila.estado = 'ambiguo';
  fila.motivo = 'resposta_ausente';
  fila.canonEnvio = JSON.stringify(local);
  fila.revisaoEnvio = 1;
  gravarFila(storage, 'conta-a', fila);

  const { estado, cliente } = servidor({ revisao: 1, documento: documento(['c0']) });
  const cego = await conta.rodarFila(cliente, storage, {
    uid: 'conta-a', origemOk: true, online: true, agora: 100000
  });
  assert.equal(cego.motivo, 'resposta_ausente');
  assert.equal(estado.rpcs, 0);

  const aberto = await conta.rodarFila(cliente, storage, {
    uid: 'conta-a', origemOk: true, online: true, agora: 110000, abertura: true
  });
  assert.equal(aberto.enviou, true);
  assert.equal(estado.documento.entries[0].id, 'c1');
  assert.equal(conta.lerFila(storage, 'conta-a').estado, 'enviado');
  assert.equal(storage.getItem(conta.KEY), JSON.stringify(local));

  const outra = memoria();
  outra.setItem(conta.KEY, JSON.stringify(local));
  conta.associar(outra, 'conta-a', true, false);
  conta.gravarBase(outra, 'conta-a', 1);
  const presa = conta.lerFila(outra, 'conta-a');
  presa.estado = 'ambiguo';
  presa.motivo = 'resposta_ausente';
  presa.revisaoEnvio = 1;
  gravarFila(outra, 'conta-a', presa);
  const novo = documento(['c1', 'c2']);
  outra.setItem(conta.KEY, JSON.stringify(novo));
  conta.anotarMudanca(outra, 'conta-a');
  assert.equal(conta.lerFila(outra, 'conta-a').estado, 'ambiguo');
  const segundo = servidor({ revisao: 1, documento: documento(['c0']) });
  const depois = await conta.rodarFila(segundo.cliente, outra, {
    uid: 'conta-a', origemOk: true, online: true, agora: 120000, aposSalvar: true
  });
  assert.equal(depois.enviou, true);
  assert.equal(segundo.estado.documento.entries.some((item) => item.id === 'c2'), true);
  assert.equal(outra.getItem(conta.KEY), JSON.stringify(novo));

  const pagina = fs.readFileSync(path.join(__dirname, '..', 'copia-conta-pagina.js'), 'utf8');
  assert.equal(pagina.includes("enviar('salvo')"), true);
  assert.equal(pagina.includes("enviar(copia.vazio ? true : 'abertura')"), true);
});

test('envio interrompido que chegou ao servidor adota a revisão e segue', async () => {
  const storage = memoria();
  const base = documento(['c1']);
  const enviado = documento(['c1', 'c2']);
  storage.setItem(conta.KEY, JSON.stringify(enviado));
  conta.associar(storage, 'conta-a', true, false);
  conta.gravarBase(storage, 'conta-a', 1);
  conta.registrarCopiaAceita(storage, 'conta-a', base, 1);
  const { estado, cliente } = servidor({ revisao: 1, documento: base, modo: 'perder-depois' });
  conta.anotarMudanca(storage, 'conta-a');
  const perdido = await conta.rodarFila(cliente, storage, {
    uid: 'conta-a', origemOk: true, online: true, agora: 200000, manual: true
  });
  assert.equal(perdido.motivo, 'resposta_ausente');
  assert.equal(estado.revisao, 2);
  assert.equal(conta.lerFila(storage, 'conta-a').estado, 'ambiguo');
  assert.equal(conta.lerBase(storage, 'conta-a'), 1);

  estado.modo = 'normal';
  const aberto = await conta.rodarFila(cliente, storage, {
    uid: 'conta-a', origemOk: true, online: true, agora: 210000, abertura: true
  });
  assert.equal(aberto.motivo, 'igual');
  assert.equal(conta.lerFila(storage, 'conta-a').estado, 'enviado');
  assert.equal(conta.lerBase(storage, 'conta-a'), 2);
  assert.equal(storage.getItem(conta.KEY), JSON.stringify(enviado));

  const seguinte = documento(['c1', 'c2', 'c3']);
  storage.setItem(conta.KEY, JSON.stringify(seguinte));
  conta.anotarMudanca(storage, 'conta-a');
  const depois = await conta.rodarFila(cliente, storage, {
    uid: 'conta-a', origemOk: true, online: true, agora: 220000, aposSalvar: true
  });
  assert.equal(depois.enviou, true);
  assert.equal(estado.revisao, 3);
  assert.equal(estado.documento.entries.some((item) => item.id === 'c3'), true);
  assert.equal(storage.getItem(conta.KEY), JSON.stringify(seguinte));
});

test('conteúdo diferente no servidor vira conflito visível e não sobrescreve', async () => {
  const storage = memoria();
  const local = documento(['c1', 'local']);
  const nuvem = documento(['c1', 'outro']);
  storage.setItem(conta.KEY, JSON.stringify(local));
  conta.associar(storage, 'conta-a', true, false);
  conta.gravarBase(storage, 'conta-a', 1);
  const fila = conta.lerFila(storage, 'conta-a');
  fila.estado = 'ambiguo';
  fila.motivo = 'resposta_ausente';
  fila.canonEnvio = JSON.stringify(local);
  fila.canonAceito = JSON.stringify(documento(['c1']));
  fila.revisaoEnvio = 1;
  gravarFila(storage, 'conta-a', fila);
  const { estado, cliente } = servidor({ revisao: 2, documento: nuvem });
  const r = await conta.rodarFila(cliente, storage, {
    uid: 'conta-a', origemOk: true, online: true, agora: 300000, abertura: true
  });
  assert.equal(r.motivo, 'revisao_divergente');
  assert.equal(conta.lerFila(storage, 'conta-a').estado, 'conflito');
  assert.equal(storage.getItem(conta.KEY), JSON.stringify(local));
  assert.equal(estado.documento.entries.some((item) => item.id === 'outro'), true);
  assert.equal(estado.rpcs, 0);
  const deNovo = await conta.rodarFila(cliente, storage, {
    uid: 'conta-a', origemOk: true, online: true, agora: 310000, aposSalvar: true
  });
  assert.equal(deNovo.motivo, 'revisao_divergente');
  assert.equal(storage.getItem(conta.KEY), JSON.stringify(local));
});

test('a Conta mostra pendente, ambíguo e conflito em vez de backup ligado', () => {
  const pagina = fs.readFileSync(path.join(__dirname, '..', 'copia-conta-pagina.js'), 'utf8');
  const pintar = pagina.slice(pagina.indexOf('async function pintar'), pagina.indexOf('async function enviar'));
  assert.equal(pintar.includes("fila.estado === 'pendente'"), true);
  assert.equal(pintar.includes("fila.estado === 'ambiguo'"), true);
  assert.equal(pintar.includes("fila.estado === 'conflito'"), true);
  assert.equal(pintar.includes('aviso.textContent = frase'), true);
  assert.equal(conta.textoEstado({ estado: 'pendente' }).includes('ainda vai sair'), true);
  assert.equal(conta.textoEstado({ estado: 'ambiguo' }).includes('sem resposta'), true);
  assert.equal(conta.textoEstado({ estado: 'conflito' }).includes('outro aparelho'), true);
  assert.equal(conta.textoEstado({ estado: 'ambiguo' }).includes('Backup ligado'), false);
  const app = fs.readFileSync(path.join(__dirname, '..', 'app.js'), 'utf8');
  assert.equal(app.includes('textoEstado(fila)'), true);
  const sw = fs.readFileSync(path.join(__dirname, '..', 'sw.js'), 'utf8');
  assert.equal(sw.includes("const CACHE = 'folha-zero-v26g'"), true);
});
