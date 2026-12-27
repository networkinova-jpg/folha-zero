const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { execFileSync } = require('child_process');

const raiz = path.join(__dirname, '..');
const SITE = 'https://networkinova-jpg.github.io/folha-zero/';

function pastaArtefatos() {
  const preferida = '/opt/cursor/artifacts';
  try {
    fs.mkdirSync(preferida, { recursive: true });
    fs.accessSync(preferida, fs.constants.W_OK);
    return preferida;
  } catch (_) {
    return fs.mkdtempSync(path.join(os.tmpdir(), 'folha-artefatos-'));
  }
}

function assetsDoWorker() {
  const sw = fs.readFileSync(path.join(raiz, 'sw.js'), 'utf8');
  const bloco = sw.match(/const ASSETS = \[([\s\S]*?)\];/);
  assert.ok(bloco);
  return [...bloco[1].matchAll(/'([^']+)'/g)].map((m) => m[1]);
}

function arquivoLocal(asset) {
  const rel = asset.replace(/^\.\//, '');
  return rel === '' ? 'index.html' : rel;
}

test('cada arquivo do service worker já está no site publicado ou entra no pacote', async () => {
  const assets = assetsDoWorker();
  const index = fs.readFileSync(path.join(raiz, 'index.html'), 'utf8');
  const refs = [...index.matchAll(/(?:src|href)="([^"]+)"/g)].map((m) => m[1]).filter((s) => !/^https?:/.test(s));
  const conhecidos = new Set(assets.map(arquivoLocal));
  for (const ref of refs) assert.equal(conhecidos.has(ref), true, ref);
  const obrigatorios = new Map();
  const vistos = new Set();
  const conferir = assets.concat(['./sw.js']);
  for (const asset of conferir) {
    const rel = arquivoLocal(asset);
    if (vistos.has(rel)) continue;
    vistos.add(rel);
    const local = fs.readFileSync(path.join(raiz, rel));
    const resposta = await fetch(SITE + rel);
    const remoto = Buffer.from(await resposta.arrayBuffer());
    const igual = resposta.status === 200 && remoto.equals(local);
    if (!igual) obrigatorios.set(rel, resposta.status === 200 ? 'restaurar' : 'remover');
  }
  const swTexto = fs.readFileSync(path.join(raiz, 'sw.js'), 'utf8');
  if (!swTexto.includes("const CACHE = 'folha-zero-v26g'")) {
    ['acesso.js', 'app.js', 'copia-conta.bundle.js', 'index.html', 'sw.js', 'persistencia.js', 'folha-zero-config.js', 'styles.css'].forEach((nome) => {
      assert.equal(obrigatorios.has(nome), false, nome);
    });
  } else {
    ['index.html', 'app.js', 'sw.js', 'oficial-conta.bundle.js', 'styles.css'].forEach((nome) => {
      assert.equal(fs.existsSync(path.join(raiz, nome)), true, nome);
    });
    assert.equal(fs.readFileSync(path.join(raiz, 'app.js'), 'utf8').includes('return null'), true);
  }
  assert.equal(obrigatorios.has('manifest.webmanifest'), false);
  assert.equal(obrigatorios.has('icons/icon-192.png'), false);
  assert.equal(obrigatorios.has('icons/icon-512.png'), false);
  assert.equal(obrigatorios.has('vendor/jspdf.umd.min.js'), false);
  assert.equal(obrigatorios.has('vendor/jsQR.js'), false);
  assert.equal([...obrigatorios.keys()].some((nome) => nome.includes('app-teste')), false);
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'folha-pacote-'));
  for (const rel of obrigatorios.keys()) {
    const destino = path.join(dir, rel);
    fs.mkdirSync(path.dirname(destino), { recursive: true });
    fs.copyFileSync(path.join(raiz, rel), destino);
  }
  if (obrigatorios.size === 0) return;
  const pasta = pastaArtefatos();
  const zip = path.join(pasta, 'folha-zero-integracao.zip');
  fs.mkdirSync(path.dirname(zip), { recursive: true });
  fs.rmSync(zip, { force: true });
  execFileSync('zip', ['-X', '-r', zip, '.'], { cwd: dir });
  const nomes = execFileSync('unzip', ['-Z1', zip], { encoding: 'utf8' }).trim().split('\n').filter((nome) => nome && !nome.endsWith('/')).sort();
  assert.deepEqual(nomes, [...obrigatorios.keys()].sort());
  fs.writeFileSync(path.join(pasta, 'folha-zero-integracao-arquivos.json'), JSON.stringify({
    site: SITE,
    arquivos: [...obrigatorios.keys()].sort(),
    rollback: Object.fromEntries(obrigatorios)
  }, null, 2));
});
