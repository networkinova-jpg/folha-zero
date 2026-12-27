# Voltar da versão candidata 24 para a v23

A produção publicada continua sendo a v23, commit `7ddd4f75`, cache `folha-zero-v23`. Esta candidata não foi publicada.

Para desfazer no aparelho de teste, sem apagar `folhazero_v1`:

1. Recolocar `index.html`, `app.js` e `sw.js` do commit `7ddd4f75`.
2. Recolocar `copia-conta.bundle.js` e `login-google.js` desse mesmo commit, se o pacote novo já tiver sido aberto.
3. Remover `oficial-conta.bundle.js` se ele tiver sido enviado.
4. Não limpar o armazenamento do navegador. A chave `folhazero_v1` não muda de nome e não é recriada por esta volta.

A v23 não conhece a pausa `Almoço/café`. Se alguém já tiver gravado essa pausa, o lançamento continua no aparelho. A v23 trata o motivo como pausa comum até a pessoa editar.
