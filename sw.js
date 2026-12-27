const CACHE = 'folha-zero-v27';
const ASSETS = ['./', './index.html', './styles.css', './app.js', './persistencia.js', './acesso.js', './copia-conta.bundle.js', './oficial-conta.bundle.js', './folha-zero-config.js', './manifest.webmanifest', './manifest-gestao.webmanifest', './manifest-gestao-worker.webmanifest', './icons/icon-192.png', './icons/icon-512.png', './icons/icon-gestao-192.png', './icons/icon-gestao-512.png', './vendor/jspdf.umd.min.js', './vendor/jsQR.js', './admin.html', './admin-painel.bundle.js', './gestao.html', './gestao-producao.bundle.js', './gestao-marca.js', './icons/logo-oficina-exemplo.png'];
self.addEventListener('install', e => {
  // cache: 'reload' evita pegar arquivos velhos do cache HTTP ao instalar a versão nova
  e.waitUntil(caches.open(CACHE).then(c => c.addAll(ASSETS.map(u => new Request(u, { cache: 'reload' })))).then(() => self.skipWaiting()));
});
self.addEventListener('activate', e => {
  e.waitUntil(caches.keys().then(keys => Promise.all(keys.filter(k => k.startsWith('folha-zero-') && k !== CACHE).map(k => caches.delete(k)))).then(() => self.clients.claim()));
});
function paginaDeReserva(url) {
  const caminho = url.pathname || '';
  if (caminho.indexOf('gestao') >= 0) return './gestao.html';
  if (caminho.indexOf('admin') >= 0) return './admin.html';
  return './index.html';
}
self.addEventListener('fetch', e => {
  if (e.request.method !== 'GET') return;
  const url = new URL(e.request.url);
  if (url.origin !== location.origin) return;
  e.respondWith(
    caches.match(e.request, { ignoreSearch: true }).then(hit => {
      const net = fetch(e.request).then(res => {
        if (res && res.ok) { const copy = res.clone(); caches.open(CACHE).then(c => c.put(e.request, copy)); }
        return res;
      }).catch(() => hit || caches.match(paginaDeReserva(url)));
      return hit || net;
    })
  );
});
