import { createClient } from '@supabase/supabase-js';
import { FOLHA_ZERO_CONFIG } from './folha-zero-config.js';
import './login-google.js';
import './copia-conta.js';

const C = globalThis.FolhaCopiaConta;
const L = globalThis.FolhaLoginGoogle;
const caixa = document.getElementById('copia-conta');
const ULTIMA = 'folhazero_conta_ultima';
if (caixa && C && L) {
  caixa.innerHTML = [
    '<p id="st-copia-conta" class="hint"></p>',
    '<details id="copia-restaurar">',
    '<summary>Restaurar backup neste aparelho</summary>',
    '<p class="hint">A restauração mostra quantos lançamentos virão e só troca depois da sua confirmação.</p>',
    '<p id="st-copia-previa" class="hint"></p>',
    '<button type="button" class="btn ghost" id="btn-copia-previa">Ver prévia do backup da conta</button>',
    '<button type="button" class="btn primary" id="btn-copia-confirmar" disabled>Confirmar restauração neste aparelho</button>',
    '</details>'
  ].join('');
  const texto = (valor) => { const el = document.getElementById('st-copia-conta'); if (el) el.textContent = valor; };
  let pendente = null;
  let espera = 0;

  function cliente() {
    const cfg = FOLHA_ZERO_CONFIG || {};
    if (!cfg.url || !String(cfg.publishableKey || '').startsWith('sb_publishable_')) return null;
    return createClient(cfg.url, cfg.publishableKey, {
      auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: true, flowType: 'pkce' }
    });
  }

  function origemOk() {
    return L.podeIniciarGoogleProducao(window.location).ok;
  }

  async function sessao() {
    const supabase = cliente();
    if (!supabase) return null;
    const { data } = await supabase.auth.getSession();
    return data && data.session;
  }

  function quando(iso) {
    if (!iso) return '';
    const data = new Date(iso);
    if (Number.isNaN(data.getTime())) return '';
    return data.toLocaleString('pt-BR');
  }

  async function pintar(problema) {
    const aviso = document.getElementById('s-nuvem-info');
    const uid = localStorage.getItem(C.VINCULO);
    const atual = await sessao();
    let frase = 'Entre na conta para ligar o backup. Os lançamentos continuam neste aparelho.';
    if (problema) frase = problema;
    else if (uid && atual && atual.user && uid === atual.user.id) {
      const fila = C.lerFila(localStorage, uid);
      const hora = quando(localStorage.getItem(ULTIMA));
      if (fila.estado === 'pendente' || fila.estado === 'enviando' || fila.estado === 'ambiguo' || fila.estado === 'conflito' || fila.estado === 'erro' || fila.estado === 'bloqueado') {
        frase = fila.estado === 'enviando' ? 'Enviando o backup da conta.' : fila.estado === 'pendente' ? 'Backup pendente. A cópia sai de novo em seguida.' : C.textoEstado(fila);
      } else {
        frase = hora ? 'Backup ligado. Última cópia: ' + hora : 'Backup ligado. A primeira cópia sai no próximo lançamento salvo.';
      }
    } else if (atual && atual.user && !uid) {
      frase = 'O backup da conta ainda não ligou. Os lançamentos continuam neste aparelho.';
    }
    if (aviso) aviso.textContent = frase;
    texto(frase);
  }

  async function enviar(modo) {
    const supabase = cliente();
    const atual = await sessao();
    if (!supabase || !atual || !atual.user) return;
    const antes = localStorage.getItem(C.KEY);
    const r = await C.rodarFila(supabase, localStorage, {
      uid: atual.user.id,
      origemOk: origemOk(),
      online: navigator.onLine !== false,
      manual: modo === true,
      retomada: modo === 'retomada',
      abertura: modo === 'abertura',
      aposSalvar: modo === 'salvo'
    });
    if (localStorage.getItem(C.KEY) !== antes) {
      C.anotarMudanca(localStorage, atual.user.id);
      clearTimeout(espera);
      espera = setTimeout(() => { enviar('salvo'); }, 800);
    }
    if (r && r.enviou) localStorage.setItem(ULTIMA, new Date().toISOString());
    await pintar();
  }

  async function ligarSeSeguro() {
    const supabase = cliente();
    const atual = await sessao();
    if (!supabase || !atual || !atual.user) { await pintar(); return; }
    if (!origemOk()) {
      await pintar('Esta página só envia o backup no endereço publicado. Os lançamentos continuam neste aparelho.');
      return;
    }
    const copia = await C.lerPropria(supabase);
    if (!copia.ok) {
      await pintar('Não foi possível ler o backup da conta agora. Os lançamentos continuam neste aparelho.');
      return;
    }
    const r = C.associarSeSeguro(localStorage, atual.user.id, copia);
    if (!r.ok && r.motivo === 'outra_origem') {
      await pintar('Esta conta já tem um backup de outro aparelho. Nada foi sobrescrito. Use Restaurar backup neste aparelho se quiser trazer essa cópia.');
      return;
    }
    if (!r.ok) {
      await pintar('O backup da conta não ligou. Os lançamentos continuam neste aparelho.');
      return;
    }
    if (copia.vazio) C.anotarMudanca(localStorage, atual.user.id);
    else if (C.lerBase(localStorage, atual.user.id) == null && copia.revisao) C.registrarCopiaAceita(localStorage, atual.user.id, copia.documento, copia.revisao);
    C.retomarFila(localStorage, atual.user.id, { abertura: true });
    await pintar();
    const fila = C.lerFila(localStorage, atual.user.id);
    if (copia.vazio || fila.estado === 'pendente' || fila.estado === 'ambiguo') await enviar(copia.vazio ? true : 'abertura');
  }

  document.getElementById('btn-copia-previa').addEventListener('click', async () => {
    const supabase = cliente();
    const atual = await sessao();
    if (!supabase || !atual) {
      document.getElementById('st-copia-previa').textContent = 'Entre na conta para ver a prévia. Nada foi gravado.';
      return;
    }
    const { data, error } = await supabase.from(C.TABELA).select('revisao,documento').limit(1);
    if (error || !data || !data[0]) {
      pendente = null;
      document.getElementById('btn-copia-confirmar').disabled = true;
      document.getElementById('st-copia-previa').textContent = 'Esta conta ainda não tem backup. Nada foi gravado neste aparelho.';
      return;
    }
    pendente = data[0];
    document.getElementById('btn-copia-confirmar').disabled = false;
    document.getElementById('st-copia-previa').textContent = 'Prévia: ' + ((pendente.documento && pendente.documento.entries) || []).length + ' lançamentos. Nada foi gravado.';
  });
  document.getElementById('btn-copia-confirmar').addEventListener('click', async () => {
    const atual = await sessao();
    if (!pendente || !atual || !atual.user) return;
    if (!window.confirm('Restaurar o backup da conta neste aparelho? Os lançamentos atuais ficam guardados numa cópia de segurança deste aparelho.')) {
      document.getElementById('st-copia-previa').textContent = 'A restauração não foi confirmada. Nada foi alterado.';
      return;
    }
    const r = C.restaurar(localStorage, pendente.documento, true);
    if (!r.ok) {
      document.getElementById('st-copia-previa').textContent = 'A restauração não foi feita. Os lançamentos deste aparelho continuam como estavam.';
      return;
    }
    C.associar(localStorage, atual.user.id, true, true);
    C.registrarCopiaAceita(localStorage, atual.user.id, pendente.documento, pendente.revisao);
    window.location.reload();
  });
  window.addEventListener('folha-conta-gravou', () => {
    const marcado = localStorage.getItem(C.VINCULO);
    if (!marcado) return;
    C.anotarMudanca(localStorage, marcado);
    clearTimeout(espera);
    espera = setTimeout(() => { enviar('salvo'); }, 800);
  });
  window.addEventListener('online', () => { enviar('retomada'); });
  ligarSeSeguro();
}
