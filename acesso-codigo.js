/* Código de acesso do convite. O código em claro só aparece na hora de gerar.
   O banco guarda o hash. Não lê folhazero_v1. */
(function (root) {
  const VALIDADE_MS = 7 * 24 * 60 * 60 * 1000;
  const LIMITE_TENTATIVAS = 5;
  const BLOQUEIO_MS = 15 * 60 * 1000;

  function emailLimpo(valor) {
    return String(valor || '').trim().toLowerCase();
  }

  function codigoLimpo(valor) {
    return String(valor || '').replace(/\D/g, '');
  }

  function hashCodigo(email, codigo) {
    const texto = emailLimpo(email) + ':' + codigoLimpo(codigo);
    if (root.crypto && root.crypto.subtle && typeof TextEncoder !== 'undefined') {
      return null;
    }
    return texto;
  }

  async function hashCodigoAsync(email, codigo) {
    const texto = emailLimpo(email) + ':' + codigoLimpo(codigo);
    if (typeof require === 'function') {
      try {
        const crypto = require('crypto');
        return crypto.createHash('sha256').update(texto).digest('hex');
      } catch (_) {}
    }
    if (root.crypto && root.crypto.subtle) {
      const dados = new TextEncoder().encode(texto);
      const buf = await root.crypto.subtle.digest('SHA-256', dados);
      return Array.from(new Uint8Array(buf), (b) => b.toString(16).padStart(2, '0')).join('');
    }
    throw new Error('hash_indisponivel');
  }

  function gerarCodigo() {
    const n = Math.floor(Math.random() * 1000000);
    return String(n).padStart(6, '0');
  }

  function estadoVazio() {
    return { tentativas: 0, bloqueadoAte: 0, usadoEm: 0, expiraEm: 0, email: '', hash: '' };
  }

  async function conferir(registro, email, codigo, agora) {
    const agoraMs = agora || Date.now();
    const atual = Object.assign(estadoVazio(), registro || {});
    if (atual.bloqueadoAte && agoraMs < atual.bloqueadoAte) {
      return { ok: false, motivo: 'bloqueado', registro: atual };
    }
    if (atual.usadoEm) return { ok: false, motivo: 'usado', registro: atual };
    if (!atual.expiraEm || agoraMs > atual.expiraEm) return { ok: false, motivo: 'expirado', registro: atual };
    const hash = await hashCodigoAsync(email, codigo);
    const emailOk = emailLimpo(email) === emailLimpo(atual.email);
    const codigoOk = codigoLimpo(codigo).length === 6 && hash === atual.hash;
    if (!emailOk || !codigoOk) {
      atual.tentativas += 1;
      if (atual.tentativas >= LIMITE_TENTATIVAS) atual.bloqueadoAte = agoraMs + BLOQUEIO_MS;
      return { ok: false, motivo: atual.bloqueadoAte ? 'bloqueado' : 'invalido', registro: atual };
    }
    atual.usadoEm = agoraMs;
    atual.tentativas = 0;
    return { ok: true, motivo: 'aceito', registro: atual };
  }

  const api = {
    VALIDADE_MS, LIMITE_TENTATIVAS, BLOQUEIO_MS,
    emailLimpo, codigoLimpo, hashCodigo, hashCodigoAsync, gerarCodigo, conferir
  };
  root.FolhaAcessoCodigo = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);
