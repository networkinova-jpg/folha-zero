/* Login Google da tela de teste.
   O retorno é sempre a própria página. Não aceita endereço vindo de campo ou query.
   A origem publicada do app fica bloqueada. Erros não mostram token. */
(function (root) {
  const ORIGEM_PRODUCAO = 'networkinova-jpg.github.io';
  function origemProducao(origem) {
    try {
      return new URL(origem).hostname === ORIGEM_PRODUCAO;
    } catch (_) {
      return true;
    }
  }

  function retornoDaPagina(location) {
    const u = new URL(location.href);
    return u.origin + u.pathname;
  }

  function retornoEstavel(location) {
    const u = new URL(location.href);
    if (u.hostname === 'networkinova-jpg.github.io' && u.pathname.indexOf('/folha-zero') === 0) {
      return 'https://networkinova-jpg.github.io/folha-zero/';
    }
    if (u.hostname === 'wild-voice-4f08.folha-zero-networkinova.workers.dev') {
      return 'https://wild-voice-4f08.folha-zero-networkinova.workers.dev/';
    }
    return u.origin + '/';
  }

  function guardarVolta(location) {
    try {
      const u = new URL(location.href);
      sessionStorage.setItem('folhazero_volta', u.pathname + u.search);
    } catch (_) {}
  }

  function destinoDaVolta(location) {
    try {
      const salvo = sessionStorage.getItem('folhazero_volta') || '';
      sessionStorage.removeItem('folhazero_volta');
      if (!salvo || salvo.indexOf('://') >= 0 || salvo.charAt(0) !== '/') return '';
      const atualUrl = new URL(location.href);
      const atual = atualUrl.pathname + atualUrl.search;
      if (salvo === atual || salvo === atualUrl.pathname) return '';
      return salvo;
    } catch (_) {
      return '';
    }
  }

  const PAGINAS_PRODUCAO = [
    'https://networkinova-jpg.github.io/folha-zero/',
    'https://networkinova-jpg.github.io/folha-zero/index.html',
    'https://wild-voice-4f08.folha-zero-networkinova.workers.dev/',
    'https://wild-voice-4f08.folha-zero-networkinova.workers.dev/index.html'
  ];

  function podeIniciarGoogleProducao(location) {
    if (!location || !location.href) return { ok: false, motivo: 'sem_pagina' };
    let redirectTo;
    try { redirectTo = retornoDaPagina(location); }
    catch (_) { return { ok: false, motivo: 'pagina_invalida' }; }
    const estavel = retornoEstavel(location);
    let caminho = '';
    try { caminho = new URL(location.href).pathname; }
    catch (_) { return { ok: false, motivo: 'pagina_invalida' }; }
    const host = new URL(location.href).hostname;
    const pages = host === 'networkinova-jpg.github.io' && (caminho === '/folha-zero' || caminho === '/folha-zero/' || caminho.indexOf('/folha-zero/') === 0);
    const worker = host === 'wild-voice-4f08.folha-zero-networkinova.workers.dev' && (caminho === '/' || caminho === '/index.html' || caminho === '/admin' || caminho === '/gestao' || caminho === '/admin.html' || caminho === '/gestao.html');
    if (!pages && !worker) return { ok: false, motivo: 'origem_nao_autorizada' };
    if ((pages && (caminho === '/folha-zero/gestao.html' || caminho === '/folha-zero/gestao')) ||
        (worker && (caminho === '/gestao.html' || caminho === '/gestao'))) {
      return { ok: true, redirectTo: estavel + 'gestao.html' };
    }
    return { ok: true, redirectTo: estavel };
  }

  function podeIniciarGoogle(location) {
    if (!location || !location.href) return { ok: false, motivo: 'sem_pagina' };
    let redirectTo;
    try { redirectTo = retornoEstavel(location); }
    catch (_) { return { ok: false, motivo: 'pagina_invalida' }; }
    if (origemProducao(location.origin) && new URL(location.href).pathname.indexOf('/folha-zero') !== 0) {
      return { ok: false, motivo: 'origem_producao' };
    }
    return { ok: true, redirectTo };
  }

  function mensagemDeErro(codigo) {
    if (codigo === 'access_denied') return 'Entrada cancelada no Google. Nenhum token foi mostrado.';
    return 'Não foi possível entrar com o Google. Nenhum token foi mostrado.';
  }

  function erroVisivelNaUrl(href) {
    const u = new URL(href);
    const hash = new URLSearchParams((u.hash || '').replace(/^#/, ''));
    const erro = u.searchParams.get('error') || hash.get('error');
    const code = u.searchParams.get('error_code') || hash.get('error_code');
    if (!erro && !code) return null;
    return mensagemDeErro(erro || code);
  }

  function limparUrl(href) {
    return retornoDaPagina({ href });
  }

  function mensagemDeSessao(href, sessao, aviso) {
    if (aviso) return aviso;
    const u = new URL(href);
    const hash = new URLSearchParams((u.hash || '').replace(/^#/, ''));
    const tinhaCodigo = u.searchParams.has('code') || hash.has('code');
    if (tinhaCodigo && !sessao) return 'O retorno chegou, mas a sessão não foi criada. Nenhum token foi mostrado.';
    if (sessao) return 'Sessão iniciada neste navegador.';
    return null;
  }

  function urlDeGoogleAceita(urlAutorizacao, projetoUrl, redirectTo) {
    let destino;
    let projeto;
    try {
      destino = new URL(urlAutorizacao);
      projeto = new URL(projetoUrl);
    } catch (_) {
      return false;
    }
    if (destino.origin !== projeto.origin) return false;
    if (destino.pathname !== '/auth/v1/authorize') return false;
    if (destino.searchParams.get('provider') !== 'google') return false;
    if (destino.searchParams.get('redirect_to') !== redirectTo) return false;
    return true;
  }

  async function iniciarGoogleProducao(cliente, location, navegar) {
    const permitido = podeIniciarGoogleProducao(location);
    if (!permitido.ok) return permitido;
    guardarVolta(location);
    const { data, error } = await cliente.auth.signInWithOAuth({
      provider: 'google',
      options: { redirectTo: permitido.redirectTo, skipBrowserRedirect: true, queryParams: { prompt: 'select_account' } }
    });
    if (error || !data || !data.url) return { ok: false, motivo: 'oauth_falhou', mensagem: mensagemDeErro(error && error.code) };
    if (!urlDeGoogleAceita(data.url, cliente.supabaseUrl, permitido.redirectTo)) {
      return { ok: false, motivo: 'destino_recusado' };
    }
    if (typeof navegar === 'function') navegar(data.url);
    return { ok: true, redirectTo: permitido.redirectTo };
  }

  async function iniciarGoogle(cliente, location, navegar) {
    const permitido = podeIniciarGoogle(location);
    if (!permitido.ok) return permitido;
    guardarVolta(location);
    const { data, error } = await cliente.auth.signInWithOAuth({
      provider: 'google',
      options: {
        redirectTo: permitido.redirectTo,
        skipBrowserRedirect: true
      }
    });
    if (error || !data || !data.url) return { ok: false, motivo: 'oauth_falhou', mensagem: mensagemDeErro(error && error.code) };
    if (!urlDeGoogleAceita(data.url, cliente.supabaseUrl, permitido.redirectTo)) {
      return { ok: false, motivo: 'destino_recusado' };
    }
    if (typeof navegar === 'function') navegar(data.url);
    return { ok: true, redirectTo: permitido.redirectTo };
  }

  const api = {
    ORIGEM_PRODUCAO,
    origemProducao,
    PAGINAS_PRODUCAO,
    podeIniciarGoogleProducao,
    podeIniciarGoogle,
    retornoDaPagina,
    retornoEstavel,
    guardarVolta,
    destinoDaVolta,
    erroVisivelNaUrl,
    limparUrl,
    mensagemDeSessao,
    urlDeGoogleAceita,
    iniciarGoogleProducao,
    iniciarGoogle,
    mensagemDeErro
  };
  root.FolhaLoginGoogle = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);
