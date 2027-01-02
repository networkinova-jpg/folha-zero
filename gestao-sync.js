/* Fila da Gestão no app oficial. Lê o lançamento e não grava em folhazero_v1. */
(function (root) {
  const CHAVE_FILA = 'folhazero_gestao_fila';
  const CHAVE_ESCOLHA = 'folhazero_gestao_escolhas';
  const CHAVE_APARELHO = 'folhazero_gestao_dispositivo';
  const CHAVE_PADRAO = 'folhazero_gestao_padrao';
  const CHAVE_RETIRADA = 'folhazero_gestao_retiradas';
  const PROIBIDOS = ['valor', 'ajudante', 'desconto', 'quinzena', 'obs', 'observacao', 'aliquota', 'documento', 'empresa'];

  const MOTIVOS_GESTAO = [
    'Faltando peça', 'Faltando vidro', 'Problemas elétricos', 'Problemas com vidro',
    'Aguardando etapa anterior', 'Aguardando vidraceiro', 'Aguardando ajuste da produção',
    'Impasse na resolução de um problema', 'Fim de expediente', 'Almoço/café'
  ];

  function pausaParaGestao(pausa) {
    const bruto = String(pausa && pausa.motivo || '').replace(/\s+/g, ' ').trim();
    const inicio = pausa && pausa.inicio ? String(pausa.inicio) : '';
    const fim = pausa && pausa.fim ? String(pausa.fim) : null;
    if (pausa && pausa.outro) return { motivo: 'Outro', outro: true, inicio: inicio, fim: fim };
    if (bruto === 'Almoço' || bruto === 'Café' || bruto === 'Almoço/café') {
      return { motivo: 'Almoço/café', outro: false, inicio: inicio, fim: fim };
    }
    if (bruto === 'Falta de peça' || bruto === 'Faltando peça') {
      return { motivo: 'Faltando peça', outro: false, inicio: inicio, fim: fim };
    }
    if (bruto === 'Aguardando aprovação') {
      return { motivo: 'Aguardando aprovação', outro: true, inicio: inicio, fim: fim };
    }
    if (bruto === 'Outro') return { motivo: 'Outro', outro: true, inicio: inicio, fim: fim };
    if (MOTIVOS_GESTAO.indexOf(bruto) >= 0) return { motivo: bruto, outro: false, inicio: inicio, fim: fim };
    return { motivo: 'Outro', outro: true, inicio: inicio, fim: fim };
  }

  function fichaEnvio(entry) {
    const e = entry && typeof entry === 'object' ? entry : {};
    const pausas = Array.isArray(e.pausas) ? e.pausas.map(pausaParaGestao) : [];
    return {
      origem: String(e.id || ''),
      os: String(e.os || ''),
      veiculo: String(e.veiculo || ''),
      setor: String(e.setor || ''),
      situacao: String(e.situacao || ''),
      dataInicio: e.dataInicio || '',
      horaInicio: e.horaInicio || null,
      dataTermino: e.dataTermino || null,
      horaTermino: e.horaTermino || null,
      pausas: pausas
    };
  }

  function textoProibido(ficha, entry) {
    const bruto = JSON.stringify(ficha);
    return PROIBIDOS.some((chave) => entry && entry[chave] != null && entry[chave] !== '' && bruto.includes(String(entry[chave])) && chave !== 'empresa');
  }

  function lerJson(storage, chave, vazio) {
    try {
      const bruto = storage.getItem(chave);
      if (!bruto) return vazio;
      const json = JSON.parse(bruto);
      return json == null ? vazio : json;
    } catch (_) {
      return vazio;
    }
  }

  function escolhas(storage) {
    const json = lerJson(storage, CHAVE_ESCOLHA, {});
    return json && typeof json === 'object' && !Array.isArray(json) ? json : {};
  }

  function marcar(storage, id, ligado) {
    const mapa = escolhas(storage);
    if (ligado) mapa[id] = true;
    else mapa[id] = false;
    storage.setItem(CHAVE_ESCOLHA, JSON.stringify(mapa));
    return mapa;
  }

  function padraoLigado(storage) {
    return storage.getItem(CHAVE_PADRAO) === '1';
  }

  function definirPadrao(storage, ligado) {
    storage.setItem(CHAVE_PADRAO, ligado ? '1' : '0');
  }

  function compartilharNovos(storage, entries) {
    if (!padraoLigado(storage)) return escolhas(storage);
    const mapa = escolhas(storage);
    (entries || []).forEach((entry) => {
      if (entry && entry.id && mapa[entry.id] !== false && mapa[entry.id] !== true) mapa[entry.id] = true;
    });
    storage.setItem(CHAVE_ESCOLHA, JSON.stringify(mapa));
    return mapa;
  }

  function fila(storage) {
    const json = lerJson(storage, CHAVE_FILA, []);
    return Array.isArray(json) ? json.filter((id) => typeof id === 'string' && id) : [];
  }

  function enfileirar(storage, ids) {
    const atual = fila(storage);
    (ids || []).forEach((id) => { if (id && atual.indexOf(id) < 0) atual.push(id); });
    storage.setItem(CHAVE_FILA, JSON.stringify(atual));
    return atual;
  }

  function tirarDaFila(storage, id) {
    const atual = fila(storage).filter((item) => item !== id);
    storage.setItem(CHAVE_FILA, JSON.stringify(atual));
    return atual;
  }

  function aparelho(storage) {
    let id = storage.getItem(CHAVE_APARELHO) || '';
    if (id.length < 8) {
      id = 'aparelho-' + Math.random().toString(36).slice(2) + Date.now().toString(36);
      storage.setItem(CHAVE_APARELHO, id);
    }
    return id;
  }

  function idsCompartilhados(storage, entries) {
    const mapa = escolhas(storage);
    return (entries || []).filter((e) => e && e.id && mapa[e.id] === true).map((e) => e.id);
  }

  function idRetirada(item) {
    if (typeof item === 'string') return item;
    if (item && typeof item === 'object' && typeof item.id === 'string') return item.id;
    return '';
  }

  function empresaRetirada(item) {
    if (item && typeof item === 'object' && typeof item.empresa === 'string') return item.empresa;
    return '';
  }

  function retiradasDetalhe(storage) {
    const json = lerJson(storage, CHAVE_RETIRADA, []);
    if (!Array.isArray(json)) return [];
    return json.map((item) => {
      const id = idRetirada(item);
      if (!id) return null;
      return { id: id, empresa: empresaRetirada(item) };
    }).filter(Boolean);
  }

  function retiradas(storage) {
    return retiradasDetalhe(storage).map((item) => item.id);
  }

  function enfileirarRetirada(storage, id, empresa) {
    if (!id) return retiradas(storage);
    const atual = retiradasDetalhe(storage);
    const empresaId = empresa ? String(empresa) : '';
    const indice = atual.findIndex((item) => item.id === id && (!empresaId || !item.empresa || item.empresa === empresaId));
    if (indice < 0) atual.push({ id: id, empresa: empresaId });
    else if (empresaId && !atual[indice].empresa) atual[indice].empresa = empresaId;
    storage.setItem(CHAVE_RETIRADA, JSON.stringify(atual));
    tirarDaFila(storage, id);
    return atual.map((item) => item.id);
  }

  function tirarRetirada(storage, id, empresa) {
    const empresaId = empresa ? String(empresa) : '';
    const atual = retiradasDetalhe(storage).filter((item) => {
      if (item.id !== id) return true;
      if (!empresaId || !item.empresa) return false;
      return item.empresa !== empresaId;
    });
    storage.setItem(CHAVE_RETIRADA, JSON.stringify(atual));
    return atual.map((item) => item.id);
  }

  const api = {
    CHAVE_FILA, CHAVE_ESCOLHA, CHAVE_APARELHO, CHAVE_PADRAO, CHAVE_RETIRADA, PROIBIDOS,
    fichaEnvio, pausaParaGestao, textoProibido, escolhas, marcar, padraoLigado, definirPadrao, compartilharNovos, fila, enfileirar, tirarDaFila, aparelho, idsCompartilhados,
    retiradas, retiradasDetalhe, enfileirarRetirada, tirarRetirada
  };
  root.FolhaGestaoSync = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);
