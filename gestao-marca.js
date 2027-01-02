/* Marca da Gestão por empresa. A empresa contribui só logo e cor.
   O nome Folha Zero permanece. Não lê nem grava folhazero_v1. */
(function (root) {
  const GENERICA = {
    slug: '',
    nome: '',
    logoUrl: '',
    cor: '#0f5c4a',
    generica: true
  };

  function slugLimpo(valor) {
    return String(valor || '').trim().toLowerCase().replace(/[^a-z0-9-]/g, '').replace(/^-+|-+$/g, '');
  }

  function slugDaPagina(loc) {
    const url = loc || {};
    const busca = new URLSearchParams(url.search || '');
    const porQuery = slugLimpo(busca.get('e'));
    if (porQuery) return porQuery;
    const caminho = String(url.pathname || '');
    const m = caminho.match(/\/gestao\/([a-z0-9-]+)\/?$/i);
    return m ? slugLimpo(m[1]) : '';
  }

  function corOk(cor) {
    return /^#[0-9A-Fa-f]{6}$/.test(String(cor || ''));
  }

  function marcaPublica(bruto, baseUrl) {
    const item = bruto && typeof bruto === 'object' ? bruto : {};
    const nome = String(item.nome || '').trim();
    const cor = corOk(item.cor) ? item.cor : GENERICA.cor;
    let logo = String(item.logo_url || item.logoUrl || '').trim();
    if (logo && logo.indexOf('http') !== 0 && logo.indexOf('icons/') !== 0 && baseUrl) {
      logo = String(baseUrl).replace(/\/$/, '') + '/storage/v1/object/public/' + logo.replace(/^\//, '');
    }
    if (!nome) return Object.assign({}, GENERICA);
    return {
      slug: slugLimpo(item.slug),
      nome: nome,
      logoUrl: logo,
      cor: cor,
      generica: false
    };
  }

  function manifesto(marca, inicio) {
    const m = marca && !marca.generica ? marca : GENERICA;
    const slug = m.slug || '';
    return {
      id: './gestao.html' + (slug ? '?e=' + slug : ''),
      name: 'Folha Zero Gestao',
      short_name: 'FZ Gestao',
      description: 'Gestao de producao da empresa',
      lang: 'pt-BR',
      start_url: inicio || ('./gestao.html' + (slug ? '?e=' + slug : '')),
      scope: './',
      display: 'standalone',
      background_color: '#eef6f3',
      theme_color: m.generica ? '#0f5c4a' : (m.cor || GENERICA.cor),
      icons: [
        { src: 'icons/icon-gestao-192.png', sizes: '192x192', type: 'image/png', purpose: 'any maskable' },
        { src: 'icons/icon-gestao-512.png', sizes: '512x512', type: 'image/png', purpose: 'any maskable' }
      ]
    };
  }

  function linkGestao(origem, slug) {
    const base = String(origem || '').replace(/\/$/, '');
    const s = slugLimpo(slug);
    if (!s) return base + '/gestao.html';
    return base + '/gestao.html?e=' + encodeURIComponent(s);
  }

  function marcaExemplo(slug) {
    if (slugLimpo(slug) !== 'oficina-exemplo') return null;
    return {
      slug: 'oficina-exemplo',
      nome: 'Oficina Exemplo',
      logo_url: 'icons/logo-oficina-exemplo.png',
      cor: '#1d4e89'
    };
  }

  const api = { GENERICA, slugLimpo, slugDaPagina, corOk, marcaPublica, manifesto, linkGestao, marcaExemplo };
  root.FolhaGestaoMarca = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);
