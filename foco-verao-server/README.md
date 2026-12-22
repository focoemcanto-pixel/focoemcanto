# FOCO VERÃO

O Worker `foco-verao` atende `escola.focoemcanto.com/verao` e `/verao/*`. O domínio da Escola continua vinculado a `hub-focoemcanto`. O painel original da Valentina, as ilustrações e os sons são carregados de uma versão fixa do projeto Pages da Escola. A edição do treino vocal é compilada junto à publicação do Worker.

Execute `node scripts/build-foco-verao-worker.cjs` para testar o motor vocal e preparar `out/foco-verao-worker`. O módulo principal é `worker.mjs`, com `voice.txt` como módulo de texto. Use o fluxo de publicação autorizado da Cloudflare com os bindings `MEDIA` para o bucket privado `foco-verao-private` e `LOGIN_LIMIT` para o limite de tentativas de login.

## Cadastro vocal

Acrescente uma entrada ao segredo `ACCOUNTS_JSON` de acordo com o modelo. Preserve os identificadores das contas existentes, pois delimitam os repertórios, o progresso e as entregas. A área do professor permite navegar entre os acessos cadastrados.

```json
[
  {
    "id": "identificador-do-acesso",
    "user": "login-do-aluno",
    "password": "<senha aleatória exclusiva>",
    "group": [
      {
        "id": "identificador-da-pessoa",
        "name": "Nome no painel",
        "focus": "Objetivo do treino",
        "steps": ["Orientação pedagógica do professor."]
      }
    ]
  }
]
```

Use identificadores em letras minúsculas ASCII, números e hífens. Um acesso vocal pode ter de uma a seis pessoas. O aquecimento é compartilhado por acesso, e repertório e gravações pertencem à área de cada pessoa. O professor entra por `/verao/professor` com o usuário `professor` e o segredo `TEACHER_PASSWORD`.

O Worker usa `SESSION_KEY` para assinar sessões e `STORAGE_KEY` para cifrar registros e mídia. Mantenha os segredos no gerenciador da Cloudflare. Preserve a chave de armazenamento nas republicações. Alterá-la requer uma migração das gravações e dos registros existentes.
