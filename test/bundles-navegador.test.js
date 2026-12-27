const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const http = require('http');
const path = require('path');
const { chromium } = require('playwright-core');

const raiz = path.join(__dirname, '..');
const tipos = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.webmanifest': 'application/manifest+json',
  '.png': 'image/png',
  '.json': 'application/json'
};

const PAGINAS = [
  { arquivo: 'index.html', bundles: ['copia-conta.bundle.js', 'oficial-conta.bundle.js'], backup: true },
  { arquivo: 'gestao.html', bundles: ['gestao-producao.bundle.js'], backup: false },
  { arquivo: 'admin.html', bundles: ['admin-painel.bundle.js'], backup: false }
];

function chromePath() {
  const candidatos = [
    process.env.CHROME_PATH,
    '/usr/bin/google-chrome',
    '/usr/bin/google-chrome-stable',
    '/usr/local/bin/google-chrome',
    '/usr/bin/chromium',
    '/usr/bin/chromium-browser'
  ].filter(Boolean);
  return candidatos.find((item) => fs.existsSync(item)) || '';
}

function bundlesPublicados() {
  const nomes = new Set();
  PAGINAS.forEach((pagina) => {
    const html = fs.readFileSync(path.join(raiz, pagina.arquivo), 'utf8');
    pagina.bundles.forEach((nome) => {
      assert.equal(html.includes(nome), true, pagina.arquivo + ' ' + nome);
      nomes.add(nome);
    });
  });
  return [...nomes];
}

function servir() {
  return new Promise((resolve) => {
    const srv = http.createServer((req, res) => {
      const rel = decodeURIComponent((req.url || '/').split('?')[0]);
      const arquivo = path.join(raiz, rel === '/' ? '/index.html' : rel);
      if (!arquivo.startsWith(raiz) || !fs.existsSync(arquivo) || fs.statSync(arquivo).isDirectory()) {
        res.writeHead(404);
        res.end('ausente');
        return;
      }
      res.writeHead(200, {
        'content-type': tipos[path.extname(arquivo)] || 'application/octet-stream',
        'cache-control': 'no-store'
      });
      fs.createReadStream(arquivo).pipe(res);
    });
    srv.listen(0, '127.0.0.1', () => resolve(srv));
  });
}

test('os pacotes publicados não pedem arquivo local com require dinâmico', () => {
  bundlesPublicados().forEach((nome) => {
    const texto = fs.readFileSync(path.join(raiz, nome), 'utf8');
    assert.equal(texto.includes('__require("./'), false, nome);
    assert.equal(/Dynamic require of ["']\.\//.test(texto), false, nome);
  });
});

test('cada pacote publicado abre no Chromium sem erro e o backup inicia', async () => {
  const executavel = chromePath();
  assert.equal(Boolean(executavel), true, 'Chrome ausente para o teste dos pacotes');
  const srv = await servir();
  const porta = srv.address().port;
  const browser = await chromium.launch({
    executablePath: executavel,
    args: ['--no-sandbox', '--disable-dev-shm-usage']
  });
  try {
    for (const pagina of PAGINAS) {
      const context = await browser.newContext({ serviceWorkers: 'block' });
      const page = await context.newPage();
      const erros = [];
      page.on('pageerror', (erro) => erros.push(String(erro && erro.message ? erro.message : erro)));
      page.on('console', (msg) => {
        if (msg.type() === 'error') erros.push(msg.text());
      });
      await page.route('**/*', (route) => {
        const url = route.request().url();
        if (url.startsWith('http://127.0.0.1:' + porta)) return route.continue();
        return route.fulfill({ status: 200, contentType: 'application/json', body: '{}' });
      });
      await page.goto('http://127.0.0.1:' + porta + '/' + pagina.arquivo, { waitUntil: 'networkidle' });
      if (pagina.backup) {
        await page.waitForFunction(() => {
          const caixa = document.getElementById('copia-conta');
          return Boolean(window.FolhaCopiaConta && caixa && caixa.dataset.pronto === '1');
        });
        const estado = await page.evaluate(() => {
          const aviso = document.getElementById('s-nuvem-info');
          const textos = [...document.querySelectorAll('#view-conta .hint, #copia-conta .hint, #s-nuvem-info')]
            .map((el) => (el.textContent || '').trim())
            .filter(Boolean);
          const frase = aviso ? aviso.textContent.trim() : '';
          return {
            modulo: Boolean(window.FolhaCopiaConta),
            restaurar: Boolean(document.getElementById('copia-restaurar')),
            duplicado: Boolean(document.getElementById('st-copia-conta')),
            frase,
            vezes: textos.filter((texto) => texto === frase).length
          };
        });
        assert.equal(estado.modulo, true);
        assert.equal(estado.restaurar, true);
        assert.equal(estado.duplicado, false);
        assert.equal(estado.frase.length > 0, true);
        assert.equal(estado.vezes, 1);
      } else {
        await page.waitForFunction(() => document.readyState === 'complete');
      }
      assert.deepEqual(erros, [], pagina.arquivo + ': ' + erros.join(' | '));
      await context.close();
    }
  } finally {
    await browser.close();
    await new Promise((resolve) => srv.close(resolve));
  }
});
