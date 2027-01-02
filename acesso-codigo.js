/* Código de acesso da Gestão. O código em claro só aparece na hora de gerar.
   A conferência fica no servidor. Não lê folhazero_v1. */
(function (root) {
  const VALIDADE_MS = 24 * 60 * 60 * 1000;
  const LIMITE_TENTATIVAS = 5;
  const LIMITE_GERAL = 40;
  const BLOQUEIO_MS = 15 * 60 * 1000;

  function emailLimpo(valor) {
    return String(valor || '').trim().toLowerCase();
  }

  function codigoLimpo(valor) {
    return String(valor || '').replace(/\D/g, '');
  }

  function emailValido(email) {
    const texto = emailLimpo(email);
    if (!texto || texto.length > 320 || /\s/.test(texto)) return false;
    return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(texto);
  }

  function mensagem(motivo) {
    if (motivo === 'email_invalido') return 'Digite o e-mail do convite.';
    if (motivo === 'codigo_invalido') return 'Digite o código de acesso de 6 números.';
    if (motivo === 'bloqueado') return 'Muitas tentativas. Espere um pouco e peça um código novo.';
    if (motivo === 'use_google') return 'Esta conta já existe. Entre com Google e aceite o convite.';
    if (motivo === 'rede') return 'Não foi possível conferir o código agora.';
    if (motivo === 'funcao_ausente') return 'A entrada por código ainda não foi ligada neste projeto.';
    return 'E-mail ou código inválido. Peça um código novo ao gestor ou ao Dono.';
  }

  function textoWhatsApp(link, email, codigo) {
    return 'Folha Zero Gestão\nLink: ' + String(link || '') + '\nE-mail: ' + emailLimpo(email) + '\nCódigo de acesso: ' + codigoLimpo(codigo);
  }

  function linkWhatsApp(link, email, codigo) {
    return 'https://wa.me/?text=' + encodeURIComponent(textoWhatsApp(link, email, codigo));
  }

  async function entrarComCodigo(cfg, email, codigo, slug) {
    const mail = emailLimpo(email);
    const digits = codigoLimpo(codigo);
    if (!emailValido(mail)) return { ok: false, motivo: 'email_invalido', mensagem: mensagem('email_invalido') };
    if (digits.length !== 6) return { ok: false, motivo: 'codigo_invalido', mensagem: mensagem('codigo_invalido') };
    const url = String(cfg && cfg.url || '').replace(/\/$/, '');
    const chave = cfg && cfg.publishableKey || '';
    if (!url || !chave || /service_role/i.test(chave)) {
      return { ok: false, motivo: 'rede', mensagem: mensagem('rede') };
    }
    try {
      const resposta = await fetch(url + '/functions/v1/gestao-entrar-codigo', {
        method: 'POST',
        headers: { 'content-type': 'application/json', apikey: chave },
        body: JSON.stringify({ email: mail, codigo: digits, slug: String(slug || '') })
      });
      let dados = null;
      try { dados = await resposta.json(); } catch (_) { dados = null; }
      if (resposta.status === 404) return { ok: false, motivo: 'funcao_ausente', mensagem: mensagem('funcao_ausente') };
      if (!resposta.ok || !dados || !dados.hashed_token) {
        const motivo = dados && dados.motivo === 'bloqueado'
          ? 'bloqueado'
          : dados && dados.motivo === 'use_google'
            ? 'use_google'
            : 'invalido';
        return { ok: false, motivo: motivo, mensagem: mensagem(motivo) };
      }
      return { ok: true, hashed_token: dados.hashed_token };
    } catch (_) {
      return { ok: false, motivo: 'rede', mensagem: mensagem('rede') };
    }
  }

  const api = {
    VALIDADE_MS, LIMITE_TENTATIVAS, LIMITE_GERAL, BLOQUEIO_MS,
    emailLimpo, codigoLimpo, emailValido, mensagem, textoWhatsApp, linkWhatsApp, entrarComCodigo
  };
  root.FolhaAcessoCodigo = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);
