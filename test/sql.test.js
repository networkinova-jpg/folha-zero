const test = require('node:test');
const { execFileSync } = require('child_process');
const path = require('path');

function postgresLocalDisponivel() {
  try {
    execFileSync('sudo', ['-n', '-u', 'postgres', 'psql', '-c', 'select 1'], { stdio: 'pipe' });
    return true;
  } catch (_) {
    return false;
  }
}

test('postgres local: migração idempotente e ataques de isolamento', (t) => {
  if (!postgresLocalDisponivel()) {
    t.skip('Postgres local não disponível no ambiente');
    return;
  }
  execFileSync('bash', [path.join(__dirname, 'sql', 'run.sh')], { stdio: 'inherit' });
});
