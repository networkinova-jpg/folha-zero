const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const marca = require('../gestao-marca.js');
const codigo = require('../acesso-codigo.js');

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
  assert.equal(marca.GENERICA.cor, '#0f5c4a');
});

test('o manifesto da empresa mantém Folha Zero e abre o link da empresa', () => {
  const man = marca.manifesto(marca.marcaPublica({
    slug: 'oficina-exemplo',
    nome: 'Oficina Exemplo',
    logo_url: 'icons/logo-oficina-exemplo.png',
    cor: '#1d4e89'
  }), './gestao.html?e=oficina-exemplo');
  assert.equal(man.name, 'Folha Zero Gestao');
  assert.equal(man.short_name, 'FZ Gestao');
  assert.equal(man.theme_color, '#1d4e89');
  assert.equal(man.start_url, './gestao.html?e=oficina-exemplo');
  assert.equal(man.icons[0].src, 'icons/icon-gestao-192.png');
  const generico = marca.manifesto(marca.GENERICA);
  assert.equal(generico.name, 'Folha Zero Gestao');
  assert.equal(marca.linkGestao('https://exemplo.test', 'oficina-exemplo'), 'https://exemplo.test/gestao.html?e=oficina-exemplo');
});

test('a entrada da Gestão pede e-mail e código, com Google visível e sem cadastro aberto', () => {
  const html = fs.readFileSync(path.join(raiz, 'gestao.html'), 'utf8');
  const js = fs.readFileSync(path.join(raiz, 'gestao-producao.js'), 'utf8');
  const edge = fs.readFileSync(path.join(raiz, 'supabase/functions/gestao-entrar-codigo/index.ts'), 'utf8');
  assert.equal(html.includes('Digite seu e-mail'), true);
  assert.equal(html.includes('Entrar com Google'), true);
  assert.equal(html.includes('Criar conta'), false);
  assert.equal(html.includes('id="acesso-codigo"'), true);
  assert.equal(html.includes('Folha Zero Gestão'), true);
  assert.equal(js.includes('verifyOtp'), true);
  assert.equal(js.includes('criarConta'), false);
  assert.equal(js.includes('signInWithOtp'), false);
  assert.equal(js.includes('shouldCreateUser'), false);
  assert.equal(js.includes('gestao-entrar-codigo'), false);
  assert.equal(fs.readFileSync(path.join(raiz, 'acesso-codigo.js'), 'utf8').includes('gestao-entrar-codigo'), true);
  assert.equal(edge.includes('generateLink'), true);
  assert.equal(edge.includes('listUsers'), false);
  assert.equal(edge.includes('gestao_reservar_codigo'), true);
  assert.equal(edge.includes('gestao_liberar_codigo'), true);
  assert.equal(edge.includes('gestao_confirmar_codigo'), true);
  assert.equal(edge.includes('gestao_marcar_conta_por_email'), true);
  assert.equal(edge.includes('marcar_conta'), true);
  assert.equal(edge.includes('folha_codigo_acesso'), true);
  assert.equal(edge.includes('app_metadata'), true);
  assert.equal(edge.includes('smtp'), false);
  assert.equal(edge.includes('service_role'), false);
  assert.equal(edge.includes('SUPABASE_SERVICE_ROLE_KEY'), true);
  assert.equal(html.includes('\u2014'), false);
  assert.equal(js.includes('\u2014'), false);
});

test('o código de acesso não usa Math.random e o WhatsApp só abre o compartilhamento', () => {
  const sql = fs.readFileSync(path.join(raiz, 'supabase/migrations/20270102170000_gestao_codigo_acesso.sql'), 'utf8');
  const seguro = fs.readFileSync(path.join(raiz, 'supabase/migrations/20270102180000_gestao_codigo_seguranca.sql'), 'utf8');
  const marcaSql = fs.readFileSync(path.join(raiz, 'supabase/migrations/20270102181000_gestao_marca_seguranca.sql'), 'utf8');
  const painel = fs.readFileSync(path.join(raiz, 'admin-painel.js'), 'utf8');
  const gestao = fs.readFileSync(path.join(raiz, 'gestao-producao.js'), 'utf8');
  const admin = fs.readFileSync(path.join(raiz, 'admin.html'), 'utf8');
  assert.equal(sql.includes('gen_random_uuid()'), true);
  assert.equal(sql.includes('random()'), false);
  assert.equal(sql.includes('codigo_hash'), true);
  assert.equal(sql.includes('codigo_sal'), true);
  assert.equal(seguro.includes('gestao_hmac'), true);
  assert.equal(seguro.includes("interval '2 hours'"), true);
  assert.equal(seguro.includes("'geral'"), false);
  assert.equal(seguro.includes('use_google'), true);
  assert.equal(marcaSql.includes('revoke usage on schema private from anon'), true);
  assert.equal(marcaSql.includes('drop policy if exists gestao_logos_leitura'), true);
  const revisao = fs.readFileSync(path.join(raiz, 'supabase/migrations/20270102182000_gestao_revisao_fase2.sql'), 'utf8');
  assert.equal(revisao.includes("'status_antes_arquivo', e.status_antes_arquivo"), true);
  assert.equal(revisao.includes("'slug', e.slug"), true);
  assert.equal(revisao.includes('gestao_logos_dono_select'), true);
  assert.equal(revisao.includes("to authenticated"), true);
  assert.equal(revisao.includes('to anon, authenticated'), false);
  assert.equal(revisao.includes('last_sign_in_at is null'), true);
  assert.equal(gestao.includes('window.open(C.linkWhatsApp'), true);
  assert.equal(gestao.includes("texto('st-convite', 'Código de acesso: ' + codigoGerado"), true);
  assert.equal(/gerarCodigoPrestador[\s\S]*window\.open\(C\.linkWhatsApp/.test(gestao), true);
  assert.equal(gestao.includes('Copiar código'), true);
  assert.equal(gestao.includes('Copiar código do convite'), true);
  assert.equal(painel.includes('Copiar código do convite'), true);
  assert.equal(painel.includes('Convite criado. Copie o código'), false);
  assert.equal(painel.includes('Código:'), false);
  assert.equal(fs.readFileSync(path.join(raiz, 'supabase/migrations/20270102183000_gestao_conta_codigo_origem.sql'), 'utf8').includes('folha_codigo_acesso'), true);
  assert.equal(fs.readFileSync(path.join(raiz, 'index.html'), 'utf8').includes('Não é o código de acesso de 6 números'), true);
  assert.equal(codigo.linkWhatsApp('https://exemplo.test/gestao.html?e=oficina', 'gestor@example.invalid', '123456').startsWith('https://wa.me/?text='), true);
  assert.equal(admin.includes('Link da Gestão da empresa'), true);
  assert.equal(admin.includes('Gerar código de acesso'), true);
  assert.equal(admin.includes('btn-link-whatsapp'), true);
  assert.equal(painel.includes('wa.me'), true);
  assert.equal(painel.includes("['E-mail', 'Tipo', 'Status', 'Código']"), false);
  assert.equal(admin.includes('\u2014'), false);
});

test('a leitura anônima da marca não abre dado privado e o cache sobe para v30', () => {
  const sql = fs.readFileSync(path.join(raiz, 'supabase/migrations/20270102160000_gestao_marca_empresa.sql'), 'utf8');
  const docs = fs.readFileSync(path.join(raiz, 'docs/gestao-marca-v27.md'), 'utf8');
  const marcaJs = fs.readFileSync(path.join(raiz, 'gestao-marca.js'), 'utf8');
  const gestao = fs.readFileSync(path.join(raiz, 'gestao-producao.js'), 'utf8');
  const painel = fs.readFileSync(path.join(raiz, 'admin-painel.js'), 'utf8');
  const sw = fs.readFileSync(path.join(raiz, 'sw.js'), 'utf8');
  const index = fs.readFileSync(path.join(raiz, 'index.html'), 'utf8');
  const admin = fs.readFileSync(path.join(raiz, 'admin.html'), 'utf8');
  assert.equal(sql.includes("'nome', linha.nome"), true);
  assert.equal(sql.includes("'logo_url'"), true);
  assert.equal(sql.includes("'cor'"), true);
  assert.equal(sql.includes('grant execute on function public.gestao_marca_por_slug(text) to anon, authenticated'), true);
  assert.equal(sql.includes('security invoker'), true);
  assert.equal(admin.includes('Remover logo'), true);
  assert.equal(admin.includes('Voltar à cor padrão'), true);
  assert.equal(sql.includes("set search_path = ''"), true);
  assert.equal(docs.includes('Exceção') || docs.includes('leitura anônima') || docs.includes('Leitura anônima'), true);
  assert.equal(marcaJs.includes("localStorage.getItem('folhazero_v1')"), false);
  assert.equal(gestao.includes("localStorage.getItem('folhazero_v1')"), false);
  assert.equal(painel.includes("localStorage.getItem('folhazero_v1')"), false);
  assert.equal(marcaJs.includes('localStorage.removeItem'), false);
  assert.equal(index.includes('Folha Zero'), true);
  assert.equal(sw.includes("const CACHE = 'folha-zero-v30'"), true);
  assert.equal(sw.includes("k.startsWith('folha-zero-') && k !== CACHE"), true);
});
