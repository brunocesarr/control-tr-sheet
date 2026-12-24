# 0003 — Histórico de alterações no Firestore

- **Status:** aceita
- **Data:** 2026-12-24

## Contexto

O histórico ("quem mudou o quê") era gravado numa aba "Histórico" da própria
planilha. Funcionava, mas:

- cada leitura da página de histórico baixava a aba inteira (`getRows()`), e
  ela só cresce;
- a aba podia ser editada ou apagada por qualquer pessoa com acesso à
  planilha, então o registro não era confiável como auditoria;
- toda gravação disputava a mesma cota da API do Google Sheets que as
  alterações de status usam.

O projeto já usa o Firebase (login) e tem uma conta de serviço no servidor.

## Decisão

Gravar o histórico no **Cloud Firestore**, coleção `history`, um documento por
alteração, pelo servidor:

- Acesso pela API REST com a conta de serviço do Firebase (a mesma da tela
  "Usuários"), sem o SDK `firebase-admin`.
- Regras do Firestore negam tudo ao navegador (`firestore.rules`). Só o
  servidor lê e grava; a página `/history` continua lendo por
  `GET /api/v1/history`, que exige administrador.
- Leitura ordenada por um campo `at` (timestamp), com limite: a página não
  baixa mais o histórico inteiro.
- Na primeira leitura, o conteúdo da aba "Histórico" é copiado uma vez para o
  Firestore (ids determinísticos, então repetir não duplica) e um marcador
  `meta/history-import` impede novas cópias. A aba fica como estava, como
  arquivo; nada mais grava nela.
- Sem a conta de serviço configurada (`FIREBASE_CLIENT_EMAIL` /
  `FIREBASE_PRIVATE_KEY`), o app continua usando a aba, como antes.

## Consequências

- O plano gratuito (Spark) cobre o uso: 20 mil gravações e 50 mil leituras por
  dia, 1 GiB armazenado. "Marcar em lote" grava um documento por registro;
  "Zerar temporada" grava um só.
- O banco precisa existir antes do deploy (Console → Firestore → Criar banco),
  senão as alterações continuam funcionando mas o histórico delas se perde
  (a falha é registrada no log do servidor).
- Quem quiser ver o histórico na planilha passa a usar a página `/history`.
