# Marca da Gestão por empresa

A leitura anônima `gestao_marca_por_slug` existe para a tela de entrada abrir com logo, nome e cor antes do login. Ela devolve só esses três campos. Não devolve id da empresa, e-mail, nem dado de pessoa.

O link estável no GitHub Pages é `gestao.html?e=<slug>`. O caminho `/gestao/<slug>` funciona no Worker. No GitHub Pages, `404.html` redireciona esse caminho para o link com `?e=`.

## Instalação na tela inicial

O manifesto da empresa é gerado no navegador, em um endereço temporário. No Android, o Chrome costuma usar esse manifesto se ele já estiver na página na hora de instalar. No iPhone, a tela inicial usa o nome e o ícone da página, não o manifesto completo. Um ícone enviado pela empresa pode não virar o ícone final no iPhone se o Safari não aceitar esse arquivo. Sem slug, a Gestão continua com o visual genérico do Folha Zero.
