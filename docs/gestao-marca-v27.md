# Marca da empresa e código de acesso

A empresa contribui só o logo e a cor de destaque. O nome, o ícone e o restante da Gestão continuam Folha Zero. O app do prestador permanece Folha Zero.

## Link da empresa

No GitHub Pages o link estável é `gestao.html?e=<slug>`. Sem slug, a Gestão abre com o visual padrão do Folha Zero.

O caminho `/gestao/<slug>` é redirecionado por `404.html` para o link com `?e=`. Isso funciona sem servidor próprio.

## Leitura anônima da marca

A tela de entrada precisa mostrar nome, logo e cor antes do login. Por isso existe a função `public.gestao_marca_por_slug`, executável por `anon`.

Ela devolve só `nome`, `logo_url` e `cor`. Não devolve id da empresa, e-mail, convite, lista de empresas nem dado de pessoa. Sem o slug, ninguém lista as empresas.

O bucket `gestao-logos` é público só para leitura do arquivo do logo. A gravação fica com o Dono.

## Código de acesso

O Dono ou o gestor gera um código de 6 dígitos no Painel ou na Gestão. O código vale 24 horas, é de uso único, fica preso ao e-mail e à empresa, e pode ser revogado. O banco guarda só o hash com sal.

O envio é manual: copiar ou abrir o WhatsApp. O app não manda mensagem sozinho.

A conferência ocorre na Edge Function `gestao-entrar-codigo`, com `generateLink` no servidor e sem SMTP. Não há cadastro com e-mail sem verificação.

A aprovação do Dono para convite de gestor continua igual.

## Instalação

O PWA continua Folha Zero Gestão. No link da empresa, o manifesto mantém o nome e os ícones do Folha Zero e grava o `start_url` daquela empresa, para o atalho instalado abrir a Gestão certa.
