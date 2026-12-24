# 0002 · Login com Firebase Auth e acesso pela planilha

- **Status:** aceita (etapas 1 e 2 implementadas)
- **Proposta e decisão:** 23/12/2026
- **Substitui:** [0001 · Dependência do plano gratuito do Appwrite](./0001-dependencia-do-appwrite.md)

## Contexto

A 0001 escolheu "Entrar com Google" (opção C) como solução definitiva. Na
revisão, apareceram duas condições que a descartam:

- **Nem todos os usuários têm conta Google.** A opção C exigiria isso.
- **São no máximo 10 usuários**, com três papéis: o **dono** (quem desenvolve),
  um **administrador** (decide quem acessa o painel) e os **usuários**.

O problema de fundo continua o da 0001: o plano Free do Appwrite pausa
projetos parados por 7 dias e apaga os que ficam 90 dias pausados.

## Decisão

1. **Quem confere a senha: Firebase Authentication**, plano Spark (grátis),
   login por e-mail e senha. Com 10 pessoas, o uso fica muito abaixo de
   qualquer limite. Que se saiba hoje, projetos parados não são pausados nem
   apagados.
2. **Quem pode entrar e como: a aba "Usuários" da planilha** (E-mail, Nome,
   Papel, Ativo). Ter conta no Firebase não dá acesso. O servidor confere a aba
   no login e a cada ~1 minuto depois disso.
3. **O dono fica em `OWNER_EMAILS`**, uma variável de ambiente: entra sempre,
   como admin, sem depender da planilha.
4. **Sem cadastro aberto e sem "esqueci minha senha" por e-mail**, por
   enquanto. Contas são criadas pelo admin, e quem esquece a senha pede ao admin.
5. **Em duas etapas:**
   - **Etapa 1 (feita):** o admin gerencia pelo Console do Firebase (cria e apaga
     contas) e pela aba da planilha (papel e bloqueio).
   - **Etapa 2 (feita):** a tela "Usuários" (`/users`), só para admin: criar
     login com senha inicial, definir nova senha, bloquear, mudar papel e
     remover. Usa a service account do Firebase Admin
     (`FIREBASE_CLIENT_EMAIL` / `FIREBASE_PRIVATE_KEY`) pela API REST do
     Identity Toolkit (`helpers/firebase-admin.ts`), sem o pacote
     `firebase-admin`, que traria Firestore e gRPC ao bundle sem uso.
   - A tela grava em ordem segura: para dar acesso, primeiro a conta e por
     último a linha; para tirar, primeiro a linha. Uma operação interrompida
     nunca deixa alguém com mais acesso que o pretendido.
   - Bloquear também desativa a conta no Firebase, então a pessoa não
     consegue nem entrar de novo.

## Como funciona

- O navegador entra no Firebase e manda o **ID token** para
  `POST /api/v1/auth/session`.
- O servidor verifica o token com as chaves públicas do Google
  (`helpers/firebase-token.ts`). Isso não usa Admin SDK nem chave secreta.
- O servidor confere o e-mail na aba (`helpers/user-access.ts`) e grava o
  cookie de sessão de sempre. `proxy.ts`, `requireAdmin()` e as rotas da
  planilha não mudaram.
- Se a planilha não responder, **sessões abertas continuam** (com o papel do
  cookie) e **novos logins são recusados** com uma mensagem para tentar de novo.
- O SDK do Firebase só é baixado para entrar, renovar o cookie ou mudar o
  perfil. O carregamento normal das páginas usa só o cookie.

## Consequências

- **Saíram:** o Appwrite, as telas de cadastro e recuperação de senha, a
  desativação da própria conta, a troca de e-mail pelo perfil, o keep-alive
  (rota de cron, Vercel Cron e workflow do GitHub), `APPWRITE_API_KEY` e
  `CRON_SECRET`.
- **Bloquear alguém** se faz na planilha (Ativo = Não). Desativar a conta só no
  Firebase não derruba uma sessão já aberta, porque o servidor verifica o token
  sem o Admin SDK.
- **Migração:** as senhas do Appwrite não vêm junto. O admin cria cada conta no
  Firebase com uma senha inicial, e a pessoa troca a senha no perfil. Antes de
  apagar o projeto no Appwrite, confira quem tinha a label `admin` e copie para
  a coluna Papel.
- **Troca de e-mail:** o e-mail é a chave de acesso. Para trocar, o admin cria
  a conta nova e ajusta a linha na planilha.

## Fontes

- [Verificar ID tokens com uma biblioteca JWT de terceiros](https://firebase.google.com/docs/auth/admin/verify-id-tokens#verify_id_tokens_using_a_third-party_jwt_library)
- [Preços do Firebase](https://firebase.google.com/pricing)
