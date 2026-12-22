# FOCO VERÃO

O Worker `foco-verao` atende `escola.focoemcanto.com/verao` e `/verao/*`. O domínio da Escola continua vinculado a `hub-focoemcanto`. O painel original da Valentina, as ilustrações e os sons são carregados de uma versão fixa do projeto Pages da Escola. A edição do treino vocal é compilada junto à publicação do Worker.

Execute `node scripts/build-foco-verao-worker.cjs` para testar o motor vocal e preparar `out/foco-verao-worker`. O módulo principal é `worker.mjs`, com `voice.txt`, `dashboard.txt`, `keyboard.txt` e `access.txt` como módulos de texto. Use o fluxo de publicação autorizado da Cloudflare com os bindings `MEDIA` para o bucket privado `foco-verao-private` e `LOGIN_LIMIT` para o limite de tentativas de login.

## Cadastro e recuperação

Na área do professor, abra **Pré-cadastrar aluno**, escolha os módulos e informe as metas, o repertório indicado e as orientações. Encaminhe em particular apenas o login e o link individual de primeiro acesso. O link vale sete dias. Depois de confirmar o login, o aluno escolhe sua própria senha. Abrir o link não o consome. O link é consumido somente quando a senha é gravada.

Para recuperação, selecione o aluno e gere um link de recuperação. Ele vale por 30 minutos e encerra as sessões anteriores quando uma nova senha é salva. O convite segue no fragmento do endereço e é validado pelo servidor em uma requisição separada. Alterações de login preservam o identificador de conta e os escopos de prática.

Para atualizar os módulos, metas e orientações, use **Personalizar**. As músicas indicadas ficam disponíveis para inclusão no repertório editável do aluno. A personalização preserva o progresso, as entregas e os feedbacks.

A dupla Dani e Nakane continua no acesso compartilhado e define uma senha própria para a dupla. O aquecimento é registrado no perfil da dupla e o repertório e as gravações ficam nas áreas individuais. Os cadastros, credenciais derivadas e avisos usam armazenamento cifrado no bucket privado. As credenciais legadas são lidas de `ACCOUNTS_JSON`, e o professor usa o login `professor` com `TEACHER_PASSWORD`.

O Worker usa `SESSION_KEY` para assinar sessões e `STORAGE_KEY` para cifrar registros e mídia. Preserve os segredos ao publicar. Alterar a chave de armazenamento requer uma migração dos registros existentes.
