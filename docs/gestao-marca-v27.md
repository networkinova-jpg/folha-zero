# Marca da empresa e código de acesso

A empresa contribui só o logo e a cor de destaque. O nome, o ícone e o restante da Gestão continuam Folha Zero. O app do prestador permanece Folha Zero.

## Link da empresa

No GitHub Pages o link estável é `gestao.html?e=<slug>`. Sem slug, a Gestão abre com o visual padrão do Folha Zero.

O caminho `/gestao/<slug>` é redirecionado por `404.html` para o link com `?e=`. Isso funciona sem servidor próprio.

## Leitura anônima da marca

A tela de entrada precisa mostrar nome, logo e cor antes do login. Por isso existe a função `public.gestao_marca_por_slug`, executável por `anon`.

Ela devolve só `nome`, `logo_url` e `cor`. Não devolve id da empresa, e-mail, convite, lista de empresas nem dado de pessoa. Sem o slug, ninguém lista as empresas.

Essa função pública é a única exceção com poder especial no schema exposto. Assim `anon` não recebe USAGE no schema `private`.

O bucket `gestao-logos` é público só para abrir o arquivo do logo pelo endereço conhecido. `anon` não lista os arquivos. O Dono autenticado lê o bucket para enviar, trocar e apagar o logo, porque o envio com substituição precisa dessa leitura. Empresa arquivada não mostra marca.

A lista do Painel, depois de todas as migrações, devolve `status_antes_arquivo`, `slug`, `logo_path` e `cor`. Restaurar empresa arquivada continua usando o status anterior.

## Código de acesso

O Dono ou o gestor gera um código de 6 dígitos no Painel ou na Gestão. O código vale 2 horas, é de uso único, fica preso ao e-mail e à empresa, e pode ser revogado. O banco guarda só o HMAC com sal e segredo do servidor.

O código só entra em conta criada por este fluxo. Conta que já existe, inclusive a do Dono, de outro gestor ou de outro prestador, entra com Google e aceita o convite depois. O código também deixa de valer se a conta ganhar outro papel ou vínculo com outra empresa.

Se a conta foi criada por este fluxo e a marca falhou, a próxima entrada marca de novo só quando `app_metadata.folha_codigo_acesso` ficou gravado, a conta nunca entrou, não é Dono e não tem vínculo. Conta criada de outro jeito, mesmo sem nunca ter entrado, continua pedindo Google.

O código do convite da equipe continua aceito na Conta, em Mais opções, e na Gestão. Esse código não é o código de acesso de 6 números.

A reserva do código só vira uso depois que a sessão é criada. Se a sessão falhar, o código continua válido.

O limite de tentativas é por e-mail. Não há trava global.

O envio é manual: a tela mostra o código e a pessoa escolhe copiar ou abrir o WhatsApp. O app não manda mensagem sozinho.

A conferência ocorre na Edge Function `gestao-entrar-codigo`, com `generateLink` no servidor e sem SMTP. A busca da conta não usa lista paginada. Não há cadastro com e-mail sem verificação.

A aprovação do Dono para convite de gestor continua igual. Troca de gestor continua pelo convite e pela confirmação em Pedidos.

## Instalação

O PWA continua Folha Zero Gestão. No link da empresa, o manifesto mantém o nome e os ícones do Folha Zero e grava o `start_url` daquela empresa, para o atalho instalado abrir a Gestão certa.
