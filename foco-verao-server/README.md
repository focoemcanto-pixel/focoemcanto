# FOCO VERÃO

O Worker `foco-verao` atende `escola.focoemcanto.com/verao` e `/verao/*`. O domínio da Escola continua vinculado a `hub-focoemcanto`. O painel original da Valentina, as ilustrações e os sons são carregados de uma versão fixa do projeto Pages da Escola. A edição do treino vocal é compilada junto à publicação do Worker.

Execute `node scripts/build-foco-verao-worker.cjs` para testar o motor vocal e preparar `out/foco-verao-worker`. O módulo principal é `worker.mjs`, com `voice.txt` e `dashboard.txt` como módulos de texto. Use o fluxo de publicação autorizado da Cloudflare com os bindings `MEDIA` para o bucket privado `foco-verao-private` e `LOGIN_LIMIT` para o limite de tentativas de login.

## Cadastro e recuperação

Na área do professor, abra **Pré-cadastrar aluno**, escolha os módulos e informe as metas, o repertório indicado e as orientações. O código de primeiro acesso vale por 24 horas. Envie o login e o código ao aluno em particular para ele definir a senha. Para recuperação, selecione o aluno e gere um novo código. O código de recuperação vale por 30 minutos e, quando usado, encerra as sessões anteriores daquele acesso.

Para atualizar os módulos, metas e orientações, use **Personalizar**. As músicas indicadas ficam disponíveis para inclusão no repertório editável do aluno. A personalização preserva o progresso, as entregas e os feedbacks.

A dupla Dani e Nakane continua no acesso compartilhado. O aquecimento é registrado no perfil da dupla e o repertório e as gravações ficam nas áreas individuais. Os cadastros, credenciais derivadas e avisos usam armazenamento cifrado no bucket privado. As credenciais legadas são lidas de `ACCOUNTS_JSON`, e o professor usa o login `professor` com `TEACHER_PASSWORD`.

O Worker usa `SESSION_KEY` para assinar sessões e `STORAGE_KEY` para cifrar registros e mídia. Preserve os segredos ao publicar. Alterar a chave de armazenamento requer uma migração dos registros existentes.
