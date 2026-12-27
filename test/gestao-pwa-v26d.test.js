const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');

const raiz = path.join(__dirname, '..');

test('a Gestão tem manifesto, ícones e cache próprios sem mexer no armazenamento', () => {
  const pages = JSON.parse(fs.readFileSync(path.join(raiz, 'manifest-gestao.webmanifest'), 'utf8'));
  const worker = JSON.parse(fs.readFileSync(path.join(raiz, 'manifest-gestao-worker.webmanifest'), 'utf8'));
  const prestador = JSON.parse(fs.readFileSync(path.join(raiz, 'manifest.webmanifest'), 'utf8'));
  const html = fs.readFileSync(path.join(raiz, 'gestao.html'), 'utf8');
  const index = fs.readFileSync(path.join(raiz, 'index.html'), 'utf8');
  const sw = fs.readFileSync(path.join(raiz, 'sw.js'), 'utf8');
  const pagina = fs.readFileSync(path.join(raiz, 'gestao-producao.js'), 'utf8');

  assert.equal(pages.name, 'Folha Zero Gestao');
  assert.equal(pages.short_name, 'FZ Gestao');
  assert.equal(pages.start_url, './gestao.html');
  assert.equal(pages.scope, './');
  assert.equal(worker.start_url, './gestao');
  assert.equal(worker.scope, './');
  assert.equal(pages.theme_color, '#0f5c4a');
  assert.notEqual(pages.theme_color, prestador.theme_color);
  assert.equal(pages.icons.some((icone) => icone.src === 'icons/icon-gestao-192.png' && icone.purpose.indexOf('maskable') >= 0), true);
  assert.equal(pages.icons.some((icone) => icone.src === 'icons/icon-gestao-512.png' && icone.sizes === '512x512'), true);
  assert.equal(fs.existsSync(path.join(raiz, 'icons/icon-gestao-192.png')), true);
  assert.equal(fs.existsSync(path.join(raiz, 'icons/icon-gestao-512.png')), true);
  assert.equal(html.includes('manifest-gestao.webmanifest'), true);
  assert.equal(html.includes('manifest-gestao-worker.webmanifest'), true);
  assert.equal(html.includes('Instalar a Gestão no celular'), true);
  assert.equal(html.includes('Compartilhar'), true);
  assert.equal(html.includes('Adicionar à Tela de Início'), true);
  assert.equal(html.includes('Peça um convite ao gestor da empresa'), true);
  assert.equal(index.includes('Instale a Gestão no celular'), true);
  assert.equal(index.includes('id="dica-instalar-gestao"'), true);
  assert.equal(pagina.includes('beforeinstallprompt'), true);
  assert.equal(pagina.includes("register('sw.js')"), true);
  assert.equal(sw.includes("const CACHE = 'folha-zero-v26f'"), true);
  assert.equal(sw.includes('manifest-gestao.webmanifest'), true);
  assert.equal(sw.includes('icon-gestao-192.png'), true);
  assert.equal(sw.includes('gestao.html'), true);
  assert.equal(sw.includes('localStorage'), false);
  assert.equal(sw.includes('folhazero_v1'), false);
  assert.equal(html.includes('\u2014'), false);
  assert.equal(index.includes('\u2014'), false);
});
