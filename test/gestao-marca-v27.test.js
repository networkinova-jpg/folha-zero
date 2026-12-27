const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const marca = require('../gestao-marca.js');

const raiz = path.join(__dirname, '..');

test('a marca por slug carrega nome, logo e cor, e sem slug fica genérica', () => {
  assert.equal(marca.slugDaPagina({ search: '?e=oficina-exemplo', pathname: '/gestao.html' }), 'oficina-exemplo');
  assert.equal(marca.slugDaPagina({ search: '', pathname: '/gestao/oficina-exemplo' }), 'oficina-exemplo');
  assert.equal(marca.slugDaPagina({ search: '', pathname: '/gestao.html' }), '');
  const publica = marca.marcaPublica({
    nome: 'Oficina Exemplo',
    logo_url: 'gestao-logos/oficina-exemplo/logo.png',
    cor: '#1d4e89',
    id: 'nao-deve-sair',
    gerente_email: 'gestor@example.invalid'
  }, 'https://exemplo.supabase.co');
  assert.equal(publica.nome, 'Oficina Exemplo');
  assert.equal(publica.cor, '#1d4e89');
  assert.equal(publica.logoUrl, 'https://exemplo.supabase.co/storage/v1/object/public/gestao-logos/oficina-exemplo/logo.png');
  assert.equal(Object.prototype.hasOwnProperty.call(publica, 'id'), false);
  assert.equal(JSON.stringify(publica).includes('gestor@'), false);
  assert.equal(marca.marcaPublica({}, '').generica, true);
  assert.equal(marca.GENERICA.nome, 'Folha Zero Gestão');
});

test('o manifesto por slug usa o nome e a cor da empresa', () => {
  const man = marca.manifesto(marca.marcaPublica({
    slug: 'oficina-exemplo',
    nome: 'Oficina Exemplo',
    logo_url: 'icons/logo-oficina-exemplo.png',
    cor: '#1d4e89'
  }), './gestao.html?e=oficina-exemplo');
  assert.equal(man.name, 'Oficina Exemplo');
  assert.equal(man.theme_color, '#1d4e89');
  assert.equal(man.start_url, './gestao.html?e=oficina-exemplo');
  assert.equal(man.icons[0].src, 'icons/logo-oficina-exemplo.png');
  const generico = marca.manifesto(marca.GENERICA);
  assert.equal(generico.name, 'Folha Zero Gestão');
  assert.equal(marca.linkGestao('https://exemplo.test', 'oficina-exemplo', false), 'https://exemplo.test/gestao.html?e=oficina-exemplo');
  assert.equal(marca.linkGestao('https://exemplo.test', 'oficina-exemplo', true), 'https://exemplo.test/gestao/oficina-exemplo');
});

test('a entrada da Gestão pede e-mail e código, sem criar conta com senha', () => {
  const html = fs.readFileSync(path.join(raiz, 'gestao.html'), 'utf8');
  const js = fs.readFileSync(path.join(raiz, 'gestao-producao.js'), 'utf8');
  assert.equal(html.includes('Área da Gestão'), true);
  assert.equal(html.includes('Digite seu e-mail'), true);
  assert.equal(html.includes('Entrar com Google'), true);
  assert.equal(html.includes('id="acesso-senha"'), false);
  assert.equal(html.includes('Criar conta'), false);
  assert.equal(html.includes('id="tela-codigo"'), true);
  assert.equal(html.includes('id="btn-reenviar"'), true);
  assert.equal(js.includes('signInWithOtp'), true);
  assert.equal(js.includes('shouldCreateUser: true'), true);
  assert.equal(js.includes('verifyOtp'), true);
  assert.equal(js.includes('criarConta'), false);
  assert.equal(html.includes('\u2014'), false);
  assert.equal(js.includes('\u2014'), false);
});

test('a leitura anônima da marca não abre dado privado e o painel mostra o link', () => {
  const sql = fs.readFileSync(path.join(raiz, 'supabase/migrations/20261227200000_gestao_marca_empresa.sql'), 'utf8');
  const admin = fs.readFileSync(path.join(raiz, 'admin.html'), 'utf8');
  const painel = fs.readFileSync(path.join(raiz, 'admin-painel.js'), 'utf8');
  assert.equal(sql.includes("'nome', linha.nome"), true);
  assert.equal(sql.includes("'logo_url'"), true);
  assert.equal(sql.includes("'cor'"), true);
  assert.equal(sql.includes('grant execute on function public.gestao_marca_por_slug(text) to anon, authenticated'), true);
  assert.equal(sql.includes('grant execute on function public.painel_gravar_marca(uuid, text, text, text) to authenticated'), true);
  assert.equal(sql.includes('security invoker'), true);
  assert.equal(sql.includes("set search_path = ''"), true);
  assert.equal(admin.includes('Link da Gestão da sua empresa'), true);
  assert.equal(admin.includes('btn-link-copiar'), true);
  assert.equal(admin.includes('btn-link-whatsapp'), true);
  assert.equal(painel.includes('wa.me'), true);
  assert.equal(admin.includes('\u2014'), false);
});

test('a marca da Gestão não mexe em folhazero_v1 e o cache é v27', () => {
  const marcaJs = fs.readFileSync(path.join(raiz, 'gestao-marca.js'), 'utf8');
  const gestao = fs.readFileSync(path.join(raiz, 'gestao-producao.js'), 'utf8');
  const painel = fs.readFileSync(path.join(raiz, 'admin-painel.js'), 'utf8');
  const sw = fs.readFileSync(path.join(raiz, 'sw.js'), 'utf8');
  assert.equal(marcaJs.includes('folhazero_v1'), false);
  assert.equal(gestao.includes('folhazero_v1'), false);
  assert.equal(painel.includes('folhazero_v1'), false);
  assert.equal(sw.includes("const CACHE = 'folha-zero-v27'"), true);
  assert.equal(fs.existsSync(path.join(raiz, 'docs/smtp-hostinger.md')), true);
  assert.equal(fs.readFileSync(path.join(raiz, 'docs/smtp-hostinger.md'), 'utf8').includes('smtp.hostinger.com'), true);
});
