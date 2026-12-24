# Controle de ITR's

Painel administrativo interno para acompanhar a entrega de declarações do
**ITR — Imposto sobre a Propriedade Territorial Rural**.

Os dados vivem em uma planilha do Google Sheets (aba `Lista de ITR's`), que
continua sendo a fonte da verdade para a equipe contábil. Esta aplicação
oferece uma interface segura, filtrável e paginada sobre ela, com autenticação,
papéis, histórico de alterações, lixeira e cópias de segurança.

---

## Índice

- [Funcionalidades](#funcionalidades)
- [Papéis](#papéis)
- [Stack](#stack)
- [Arquitetura](#arquitetura)
- [Autenticação e autorização](#autenticação-e-autorização)
- [Começando](#começando)
- [Variáveis de ambiente](#variáveis-de-ambiente)
- [Configurando o Google Sheets](#configurando-o-google-sheets)
- [Configurando o login (Firebase)](#configurando-o-login-firebase)
- [Firestore: histórico, temporadas, cópias, prazo e lixeira](#firestore-histórico-temporadas-cópias-prazo-e-lixeira)
- [Redis (Upstash)](#redis-upstash)
- [Scripts](#scripts)
- [API](#api)
- [Deploy](#deploy)
- [Notas de segurança](#notas-de-segurança)

---

## Funcionalidades

- 🔐 Login por e-mail e senha via Firebase Auth, sem cadastro aberto
- 👥 Quem entra, e com qual papel, fica na aba "Usuários" da planilha, gerenciada
  pela tela `/users` (criar login, definir senha, bloquear, mudar papel)
- 📊 Visão geral (`/home`) com indicadores, progresso, ritmo e atividade recente
- 📋 Lista de registros (`/registros`) com busca por nome, CPF, CIB, imóvel e observações
- ✅ Alternância de status por linha, com atualização otimista e "Desfazer"
- ⚡ Ação em massa (até 500 linhas) que compara antes de gravar (economiza cota da API)
- 🔄 Atualização entre abas e pessoas: o painel percebe gravações dos outros em até 30 s
- 🇧🇷 Validação de CPF e CNPJ por dígito verificador, incluindo o CNPJ alfanumérico
- 🛡️ Gravação recusada se a linha da planilha mudou (inserções/ordenação feitas direto no Sheets)
- ➕ Inclusão, correção e exclusão de registros, com confirmação e "Desfazer"
- 🗑️ Lixeira: registros excluídos ficam 30 dias, inteiros, e podem ser restaurados
- 📥 Importação de até 500 registros por CSV ou colando da planilha
- 🧬 Detecção de duplicados (mesmo CPF/CNPJ + CIB) com os campos divergentes
- 🏡 Agrupamento por produtor (CPF com vários imóveis), com seleção de todos
- 📅 Data da entrega (coluna opcional `DATA ENTREGA`), ritmo da temporada e prazo
  com alerta; o prazo é editado na tela, sem deploy
- 🕓 Histórico de alterações (`/history`) com filtros e "Carregar mais"
- 🗄️ Temporadas fechadas e cópias diárias da planilha (`/arquivo`)
- 🧾 Exportação em PDF e CSV (com proteção contra injeção de fórmula)
- 🔗 Filtro, busca e página na URL: links compartilháveis e botão voltar funcionando
- 📱 Instalável como app (PWA), com página "Sem conexão"; nenhum dado fica salvo no aparelho

### Instalar no celular

- **Android (Chrome/Edge):** menu ⋮ → "Instalar app" (ou "Adicionar à tela inicial").
- **iPhone (Safari):** compartilhar → "Adicionar à Tela de Início".

O service worker (`public/sw.js`) só mostra uma página de "Sem conexão":
páginas e dados da planilha nunca são guardados no aparelho.

---

## Papéis

Definidos na coluna **Papel** da aba "Usuários" (ou pela tela `/users`):

| Papel                                 | Visão geral, registros, histórico | Marcar status e observações | Incluir, corrigir, excluir, importar | Zerar status, temporadas, cópias, prazo, lixeira, usuários |
| ------------------------------------- | :-------------------------------: | :-------------------------: | :----------------------------------: | :--------------------------------------------------------: |
| **Dono** (`OWNER_EMAILS`)             |                ✅                 |             ✅              |                  ✅                  |                             ✅                             |
| **Administrador** (`Admin…`)          |                ✅                 |             ✅              |                  ✅                  |                             ✅                             |
| **Operador** (`Operador`/`Operadora`) |                ✅                 |             ✅              |                  ❌                  |                             ❌                             |
| **Usuário** (qualquer outro valor)    |                ❌                 |             ❌              |                  ❌                  |                             ❌                             |

A interface esconde o que o papel não permite, mas quem decide é o servidor:
cada rota confere o papel de novo (`requireAdmin` / `requireOperator`).

---

## Stack

| Camada            | Tecnologia                               |
| ----------------- | ---------------------------------------- |
| Framework         | Next.js 16 (App Router) · React 19       |
| Linguagem         | TypeScript (strict)                      |
| Estilo            | Tailwind CSS v4                          |
| Autenticação      | Firebase Auth (plano Spark, grátis)      |
| Dados             | Google Sheets API (service account)      |
| Histórico e afins | Cloud Firestore (REST, só no servidor)   |
| Trava, cache, etc | Upstash Redis (REST, opcional)           |
| Estado servidor   | TanStack React Query v5                  |
| Tokens            | `jose` (HS256)                           |
| Testes            | Vitest · Playwright                      |
| Pacotes           | pnpm (versão fixada em `packageManager`) |

---

## Arquitetura

Separação em camadas — cada uma só conhece a camada imediatamente abaixo:

```
text
Componente (client)
↓
Context  (React Query: cache, filtro, paginação)
↓
Service  (regra de apresentação)
↓
Repository client (Axios)
↓  HTTP + cookie httpOnly
proxy.ts  ← assinatura, revogação, limite de requisições, CSP com nonce
↓
Route Handler  ← requireAdmin() / requireOperator()
↓
Repository Google (server-only, service account)
↓
Google Sheets
```

`src/repositories/google.repository.ts` e `src/helpers/jwt.ts` importam
`server-only`. Qualquer tentativa de usá-los em um componente `'use client'`
quebra o build. O CI também confere que `JWT_SECRET` não aparece no bundle do
cliente.

### Estrutura de pastas

```
src/
├─ app/                 rotas, layouts, route handlers
├─ components/          UI reutilizável
├─ configs/             env (client/server), Firebase, chaves de cache
├─ contexts/            useAuthContext, useSheetContext
├─ helpers/             jwt, sessão/papel, CSP, trava de escrita, regras de domínio
├─ hooks/               hooks de UI (persistência, atalhos, PDF, prazo…)
├─ interfaces/          tipos de domínio
├─ providers/           QueryProvider
├─ repositories/        acesso a dados (client, Google, Firestore, Redis)
├─ services/            regras de aplicação
└─ proxy.ts             proteção de rota (antigo middleware.ts; Next 16, runtime Node)
```

---

## Autenticação e autorização

O fluxo é um handshake em duas etapas. **O browser nunca assina um token e
nunca lê o cookie de sessão.**

```
text
1. signInWithEmailAndPassword(email, senha)   → Firebase confere a senha
2. user.getIdToken()                          → ID token do Firebase (RS256)
3. POST /api/v1/auth/session { idToken }
└─ servidor verifica a assinatura do token com as chaves públicas do Google
└─ confere o e-mail e o papel na aba "Usuários" (ou em OWNER_EMAILS)
└─ assina nosso token HS256 com JWT_SECRET (isAdmin + role)
└─ grava cookie httpOnly + secure + sameSite=lax
4. proxy.ts verifica a ASSINATURA em toda requisição protegida
```

Pontos importantes:

- **Ter conta no Firebase não dá acesso.** Só entra quem está na aba
  "Usuários" (e ativo) ou em `OWNER_EMAILS`.
- O papel vem da planilha, lido no servidor, **nunca** do corpo da
  requisição. A cada ~1 minuto o servidor reconfere a aba: trocar o papel
  reemite o cookie **sem** estender a sessão.
- **Revogação imediata** (com Redis): "Sair" invalida o token no servidor, e
  bloquear, remover ou redefinir a senha de alguém derruba todas as sessões
  dessa pessoa na hora, inclusive cópias do cookie.
- **Falha segura nas gravações:** se a aba "Usuários" ou a lista de
  revogação não puderem ser consultadas, páginas e leituras continuam com o
  papel assinado no cookie, mas toda gravação em `/api/v1` responde `503`.
  A exceção é `/api/v1/client-errors`.
- Os donos (`OWNER_EMAILS`) são sempre admin e não dependem da planilha.
- Gravações vindas de outro site são recusadas (`Origin` / `Sec-Fetch-Site`),
  e o login e as gravações têm limite de requisições.
- O cookie é renovado a cada 45 min com a aba aberta, e a sessão cai após
  30 min sem atividade.

### Política de senha

Novas senhas precisam de **12 a 128 caracteres**, com letra maiúscula, letra
minúscula, número e **qualquer símbolo** (espaço incluído). Senhas existentes
continuam valendo até a próxima troca. A regra fica em
`src/helpers/validators.ts` e é a mesma nas telas e na API.

---

## Começando

**Pré-requisitos:** Node 26 (veja `.nvmrc`), pnpm via Corepack, um projeto no
Firebase com login por e-mail e senha e uma service account do Google Cloud
com a Sheets API habilitada.

```
bash
git clone https://github.com/brunocesarr/control-tr-sheet.git
cd control-tr-sheet

corepack enable
pnpm install --frozen-lockfile
cp .env.example .env         # preencha os valores

pnpm dev                     # http://localhost:3000
```

Gere o `JWT_SECRET` com:

```
bash
openssl rand -base64 48
```

O servidor **aborta na inicialização** se alguma variável obrigatória estiver
ausente ou se o `JWT_SECRET` tiver menos de 32 caracteres.

---

## Variáveis de ambiente

Consulte [`.env.example`](./.env.example) para a lista comentada.

| Variável                                  | Escopo   | Obrigatória | Descrição                                                                                                    |
| ----------------------------------------- | -------- | :---------: | ------------------------------------------------------------------------------------------------------------ |
| `NEXT_PUBLIC_FIREBASE_API_KEY`            | browser  |     ✅      | `apiKey` do app web no Firebase (pública por natureza)                                                       |
| `NEXT_PUBLIC_FIREBASE_AUTH_DOMAIN`        | browser  |     ✅      | `authDomain` do app web no Firebase                                                                          |
| `NEXT_PUBLIC_FIREBASE_PROJECT_ID`         | browser  |     ✅      | `projectId` do Firebase; também valida o ID token e endereça o Firestore                                     |
| `NEXT_PUBLIC_URL_AMBIENTE_SERVER`         | browser  |     ⬜      | URL absoluta da app (padrão `VERCEL_URL` / localhost)                                                        |
| `NEXT_PUBLIC_AMBIENTE_TR_MANAGER_WEB_APP` | browser  |     ⬜      | Sufixo das chaves do localStorage por ambiente                                                               |
| `NEXT_PUBLIC_SEASON_DEADLINE`             | browser  |     ⬜      | Prazo padrão da temporada (`AAAA-MM-DD`); o prazo definido em `/arquivo` tem prioridade                      |
| `JWT_SECRET`                              | servidor |     ✅      | Assina o cookie de sessão (HS256, ≥ 32 caracteres)                                                           |
| `SESSION_TTL_SECONDS`                     | servidor |     ⬜      | Duração da sessão (padrão `3600`)                                                                            |
| `OWNER_EMAILS`                            | servidor |     ⬜      | E-mails dos donos, separados por vírgula: sempre admin                                                       |
| `FIREBASE_CLIENT_EMAIL`                   | servidor |     ⬜      | Service account do Firebase: tela Usuários e tudo do Firestore                                               |
| `FIREBASE_PRIVATE_KEY`                    | servidor |     ⬜      | `private_key` da mesma service account (`\n` literais)                                                       |
| `UPSTASH_REDIS_REST_URL`                  | servidor |     ⬜      | Redis (trava, revisão, cache, limite, revogação). Também aceita `KV_REST_API_URL`                            |
| `UPSTASH_REDIS_REST_TOKEN`                | servidor |     ⬜      | Token do Redis. Também aceita `KV_REST_API_TOKEN`                                                            |
| `SHEET_CACHE_TTL_SECONDS`                 | servidor |     ⬜      | Cache da planilha no Redis, em segundos (padrão `0` = desligado; máx. `300`). Veja a nota de LGPD abaixo     |
| `GOOGLE_SERVICE_SHEET_ID`                 | servidor |     ✅      | ID da planilha                                                                                               |
| `GOOGLE_SERVICE_ACCOUNT_EMAIL`            | servidor |     ✅      | E-mail da service account                                                                                    |
| `GOOGLE_PRIVATE_KEY`                      | servidor |     ✅      | Chave privada PEM da service account (`\n` literais)                                                         |
| `GOOGLE_SHEET_TAB_NAME`                   | servidor |     ⬜      | Nome da aba (padrão `Lista de ITR's`)                                                                        |
| `GOOGLE_SHEET_USERS_TAB_NAME`             | servidor |     ⬜      | Aba de usuários (padrão `Usuários`; criada no 1º login)                                                      |
| `GOOGLE_SHEET_HISTORY_TAB_NAME`           | servidor |     ⬜      | Aba do histórico antigo (padrão `Histórico`); com o Firestore, é copiada uma vez e não recebe mais gravações |
| `GOOGLE_SHEET_STATUS_DONE`                | servidor |     ⬜      | Texto de STATUS entregue (padrão `ENTREGUE`)                                                                 |
| `GOOGLE_SHEET_STATUS_PENDING`             | servidor |     ⬜      | Texto de STATUS pendente (padrão `NÃO ENTREGUE`)                                                             |
| `GOOGLE_SHEET_STATUS_WRITE_MODE`          | servidor |     ⬜      | `auto` \| `boolean` \| `text` (padrão `auto`)                                                                |
| `_APP_ENV`                                | —        |     ⬜      | Rótulo do ambiente; não é lido pelo código                                                                   |

> `NEXT_PUBLIC_STORAGE_OBFUSCATION_KEY` foi **removida**: o `localStorage`
> guarda só preferências de interface. Pode apagá-la da Vercel.

Na Vercel também existe `ENABLE_EXPERIMENTAL_COREPACK=1`, usada só no build.

### Baixando as variáveis da Vercel

```
bash
npx vercel link --project control-tr-sheet
npx vercel env pull --environment=production .env.vercel
```

Variáveis do tipo **Secret** não podem ser baixadas: o CLI grava
`[SENSITIVE]` no lugar.

---

## Configurando o Google Sheets

1. No Google Cloud Console, crie um projeto e habilite a **Google Sheets API**.
2. Crie uma **service account** e gere uma chave JSON.
3. Copie `client_email` → `GOOGLE_SERVICE_ACCOUNT_EMAIL` e `private_key` →
   `GOOGLE_PRIVATE_KEY`.
4. **Compartilhe a planilha** com o `client_email` como **Editor**.
5. Copie o id da planilha da URL → `GOOGLE_SERVICE_SHEET_ID`.

### Colunas

Os cabeçalhos são resolvidos de forma **insensível a maiúsculas, acentos,
pontuação e espaços múltiplos**, e a letra de cada coluna é descoberta em
tempo de execução (`HeaderResolver`). Reordenar ou renomear colunas não exige
alteração no código, desde que o cabeçalho continue reconhecível. Para aceitar
novas grafias, edite `COLUMN_ALIASES` em
[`src/helpers/sheet-headers.ts`](./src/helpers/sheet-headers.ts).

| Campo          | Cabeçalhos aceitos (exemplos)            |
| -------------- | ---------------------------------------- |
| `status`       | `STATUS`, `ENTREGUE`, `SITUAÇÃO`         |
| `cpf`          | `CPF`, `CPF/CNPJ`, `DOCUMENTO`           |
| `name`         | `NOME`, `CONTRIBUINTE`, `PROPRIETÁRIO`   |
| `cib`          | `CIB`, `NIRF`, `CÓDIGO DO IMÓVEL`        |
| `imovelRural`  | `IMÓVEL RURAL`, `PROPRIEDADE`, `FAZENDA` |
| `observations` | `OBSERVAÇÕES`, `OBS`, `NOTAS`            |
| `deliveredAt`  | `DATA ENTREGA`, `ENTREGUE EM` (opcional) |

**Data da entrega (opcional):** com a coluna, marcar como entregue grava a
data de hoje (Brasília) e voltar para pendente apaga. Ativa o ritmo semanal,
a previsão de conclusão e a data no CSV.

### Valores de status

| Interpretado como entregue                                  | Interpretado como pendente                                                                |
| ----------------------------------------------------------- | ----------------------------------------------------------------------------------------- |
| `TRUE`, `1`, `SIM`, `S`, `X`, `OK`, `ENTREGUE`, `CONCLUÍDO` | `FALSE`, `0`, vazio, `-`, `NÃO`, `N`, `NÃO ENTREGUE`, `PENDENTE`, `EM ABERTO`, `ATRASADO` |

Ao gravar, o formato original da célula é preservado (caixa de seleção ou
texto), e nenhuma escrita sai da coluna de status resolvida.

### Proteções de escrita

- **Identidade da linha:** cada linha tem um `rowKey` (hash de CPF/CNPJ + CIB,
  ou do nome). Antes de gravar, o servidor relê a linha e confere o hash; se
  alguém ordenou ou apagou linhas direto no Sheets, a gravação é recusada com
  `409` e nada é escrito.
- **Fórmulas:** nome, imóvel e observações não podem começar com `=`; no CSV
  exportado, valores iniciados por `= + - @` recebem um apóstrofo.
- **Lotes tudo ou nada:** a ação em massa grava numa única chamada.

---

## Configurando o login (Firebase)

No [Console do Firebase](https://console.firebase.google.com):

1. **Authentication → Sign-in method:** ative **E-mail/senha**.
2. **Authentication → Settings → User actions:** desmarque **Enable create
   (sign-up)**.
3. **Authentication → Settings → Authorized domains:** adicione o domínio de produção.
4. Copie `apiKey`, `authDomain` e `projectId` para as `NEXT_PUBLIC_FIREBASE_*`.
5. **Project settings → Service accounts → Generate new private key:** copie
   `client_email` e `private_key` para `FIREBASE_CLIENT_EMAIL` e
   `FIREBASE_PRIVATE_KEY`.

### Dando acesso a alguém

Pela tela **Usuários** (só para admin): crie o login com papel e senha
inicial, defina nova senha, bloqueie, troque o papel ou remova. Bloqueio,
remoção e nova senha derrubam as sessões abertas na hora (com Redis) ou em até
1 minuto (sem Redis). O dono não pode ser alterado pela tela, e ninguém
bloqueia, remove ou rebaixa a si mesmo.

A tela escreve na aba **Usuários** (que também pode ser editada à mão):

| E-mail           | Nome   | Papel         | Ativo |
| ---------------- | ------ | ------------- | ----- |
| fulano@gmail.com | Fulano | Usuário       | Sim   |
| beltrano@x.com   |        | Operador      | Sim   |
| ciclano@x.com.br |        | Administrador | Não   |

- **Ativo:** vazio ou `Sim` libera; `Não`, `Falso`, `0`, `Inativo`,
  `Bloqueado` ou `Desativado` bloqueiam. Se o e-mail aparecer em mais de uma
  linha, basta uma bloqueada para bloquear, e vale o papel mais alto.

---

## Firestore: histórico, temporadas, cópias, prazo e lixeira

Com a service account do Firebase configurada, o servidor usa o Cloud
Firestore do mesmo projeto (habilite-o no Console):

| Coleção    | Conteúdo                                                                    |
| ---------- | --------------------------------------------------------------------------- |
| `history`  | Uma entrada por alteração: data (Brasília), quem, ação, linha, antes/depois |
| `seasons`  | Foto completa da planilha ao **fechar uma temporada**                       |
| `backups`  | Cópia diária, feita no primeiro acesso do dia e mantida por 30 dias         |
| `trash`    | Registros excluídos, inteiros, por 30 dias (restauráveis em `/arquivo`)     |
| `settings` | Configurações editadas na tela (hoje: o prazo da temporada)                 |
| `meta`     | Marcadores internos (ex.: importação única da aba "Histórico")              |

As regras (`firestore.rules`) **negam todo acesso pelo navegador**; só o
servidor, com a service account, lê e grava. Publique regras e índices:

```
bash
firebase deploy --only firestore:rules,firestore:indexes
```

O índice composto `history (rowKey, at desc)` deixa o histórico de um registro
paginável; sem ele, o app usa um modo mais lento e avisa nos logs.

Sem a service account, o histórico volta à aba `Histórico` da planilha, e
temporadas, cópias, lixeira e prazo editável ficam indisponíveis (o prazo
passa a vir só de `NEXT_PUBLIC_SEASON_DEADLINE`).

---

## Redis (Upstash)

Opcional, mas recomendado em produção. Pela integração Upstash da Vercel, as
variáveis `KV_REST_API_*` já são reconhecidas.

| Uso                   | O que faz                                                                              | Sem Redis                         |
| --------------------- | -------------------------------------------------------------------------------------- | --------------------------------- |
| Trava de escrita      | Uma gravação na planilha por vez, entre todas as instâncias (`SET NX PX`)              | Ordem só dentro de cada instância |
| Revisão da planilha   | Número que muda a cada gravação; o painel consulta a cada 30 s e só recarrega se mudou | O painel não se atualiza sozinho  |
| Cache da planilha     | Lista guardada enquanto a revisão não muda (`SHEET_CACHE_TTL_SECONDS`)                 | Toda leitura vai ao Sheets        |
| Limite de requisições | Login por IP; gravações, importação, arquivo e usuários por pessoa                     | Limite por instância              |
| Revogação de sessão   | "Sair", bloqueio, remoção e nova senha invalidam tokens na hora                        | Bloqueio vale em até 1 minuto     |

Com Redis configurado mas fora do ar, gravações são **recusadas** (`503`):
recusar é recuperável; uma planilha corrompida ou um acesso revogado que
continua gravando não são.

> **LGPD:** o cache da planilha (`SHEET_CACHE_TTL_SECONDS > 0`) guarda CPF/CNPJ
> e nomes no Upstash por até esse tempo. Vem desligado; ligue só com aval da
> avaliação de LGPD do projeto. As demais chaves guardam apenas hashes.

---

## Scripts

| Comando           | Descrição                             |
| ----------------- | ------------------------------------- |
| `pnpm dev`        | Servidor de desenvolvimento           |
| `pnpm build`      | Build de produção                     |
| `pnpm start`      | Servidor de produção                  |
| `pnpm lint`       | ESLint                                |
| `pnpm typecheck`  | `tsc --noEmit`                        |
| `pnpm format`     | Verifica formatação                   |
| `pnpm format:fix` | Corrige formatação                    |
| `pnpm test`       | Vitest em modo watch                  |
| `pnpm test:run`   | Vitest com cobertura                  |
| `pnpm verify`     | Lint, tipos, formatação e testes (CI) |
| `pnpm test:e2e`   | Testes de ponta a ponta (Playwright)  |

### Decisões

- [0001 · Dependência do plano gratuito do Appwrite](./docs/decisoes/0001-dependencia-do-appwrite.md): substituída pela 0002.
- [0002 · Login com Firebase Auth e acesso pela planilha](./docs/decisoes/0002-login-com-firebase.md).
- [0003 · Histórico de alterações no Firestore](./docs/decisoes/0003-historico-no-firestore.md).
- [0004 · Temporadas fechadas e cópias diárias no Firestore](./docs/decisoes/0004-temporadas-e-copias.md).

### Monitoramento de erros

Erros e eventos viram uma linha JSON nos logs do servidor (Vercel → **Logs**):

| Evento            | Origem                                                                    |
| ----------------- | ------------------------------------------------------------------------- |
| `server-error`    | Qualquer erro capturado pelo Next.js no servidor (`onRequestError`)       |
| `client-error`    | Erros no navegador: exceções, telas de erro e falhas 5xx/de rede nas APIs |
| `user-admin`      | Ações na tela Usuários (quem fez, qual ação; sem e-mail nem senha)        |
| `season-settings` | Mudanças no prazo da temporada                                            |

CPF/CNPJ e e-mails são mascarados antes de sair do navegador e de novo no
servidor (`src/helpers/error-report.ts`). Erros 4xx esperados não são
reportados. Para monitores de disponibilidade, use `GET /api/v1/health`.

### Testes de ponta a ponta

`pnpm test:e2e` compila o app em `.next-e2e`, sobe na porta 3200 e roda
`e2e/*.spec.ts` no Chrome, em tela de celular e de desktop. **Não toca na
planilha nem no Firebase reais:** a API é simulada no navegador
(`e2e/fixtures.ts`) e qualquer chamada sem simulação reprova o teste.

---

## API

Todas as rotas exigem o cookie de sessão, exceto `auth/session` e `health`.
**Op** = operador ou admin; **Adm** = só admin.

| Método                              | Rota                                |  Papel   | Corpo / parâmetros                                                      |
| ----------------------------------- | ----------------------------------- | :------: | ----------------------------------------------------------------------- |
| `GET` · `POST` · `DELETE`           | `/api/v1/auth/session`              |    —     | `POST { idToken }` · `DELETE` revoga o token                            |
| `GET` · `HEAD`                      | `/api/v1/health`                    |    —     | —                                                                       |
| `GET`                               | `/api/v1/sheet`                     |    Op    | —                                                                       |
| `PATCH`                             | `/api/v1/sheet`                     |    Op    | `{ cellRange, rowKey, hasDone }`                                        |
| `POST`                              | `/api/v1/sheet`                     |   Adm    | `{ cpf, name, cib?, imovelRural?, observations?, hasDone? }`            |
| `DELETE`                            | `/api/v1/sheet`                     |   Adm    | `{ cellRange, rowKey }` → `{ deleted, trashed }`                        |
| `GET`                               | `/api/v1/sheet/revision`            |    Op    | → `{ enabled, revision }`                                               |
| `POST`                              | `/api/v1/sheet/update-all-status`   |   Op¹    | `{ hasDone, targets? }` (até 500 alvos)                                 |
| `PATCH`                             | `/api/v1/sheet/record`              |   Adm    | `{ cellRange, rowKey, cpf, name, cib?, imovelRural? }`                  |
| `PATCH`                             | `/api/v1/sheet/observations`        |    Op    | `{ cellRange, rowKey, observations }`                                   |
| `POST`                              | `/api/v1/sheet/import`              |   Adm    | `{ records: [...] }` (até 500)                                          |
| `GET`                               | `/api/v1/history`                   |    Op    | `?limit=&rowKey=&from=&to=&cursor=` · próxima página em `X-Next-Cursor` |
| `GET` · `PUT`                       | `/api/v1/settings/season`           | Op / Adm | `PUT { deadline: 'AAAA-MM-DD' \| null }`                                |
| `GET` · `POST`                      | `/api/v1/trash`                     |   Adm    | `POST { id }` restaura                                                  |
| `GET` · `POST`                      | `/api/v1/archive/{seasons,backups}` |   Adm    | `POST seasons { label }` (2–60 caracteres)                              |
| —                                   | `/api/v1/archive/{kind}/{id}`       |   Adm    | operações sobre uma foto específica                                     |
| `GET` · `POST` · `PATCH` · `DELETE` | `/api/v1/users`                     |   Adm    | veja `src/app/api/v1/users/route.ts`                                    |
| `POST`                              | `/api/v1/client-errors`             |    —     | relatório de erro (até 8 KB)                                            |

¹ Sem `targets` (zerar todos os status): só admin.

Códigos: `400` payload inválido · `401` sem sessão ou sessão revogada · `403`
sem permissão ou requisição de outro site · `404` não encontrado · `409` linha
alterada na planilha ou registro duplicado · `413` corpo grande demais · `422`
dado que precisa de ajuste manual · `429` muitas requisições (veja
`Retry-After`) · `503` trava, Redis ou conferência de acesso indisponíveis
(tente de novo) · `500` erro interno (mensagem genérica).

---

## Deploy

Recomendado: **Vercel**.

1. Importe o repositório.
2. Cadastre as variáveis em _Settings → Environment Variables_ (chaves PEM com
   `\n` literais).
3. Adicione a integração **Upstash Redis**.
4. Publique as regras e índices do Firestore (veja acima).
5. Faça o deploy. Se algo estiver faltando, o build falha com
   `[env] Missing or invalid required environment variable: …`.

---

## Notas de segurança

- ✅ Cookie de sessão `httpOnly`, `secure`, `sameSite=lax`; assinatura com
  `jose` e algoritmo fixado em `HS256`.
- ✅ Papel reconferido na planilha a cada ~1 min; gravações falham fechado.
- ✅ Logout e bloqueio revogam tokens no servidor (com Redis).
- ✅ **CSP com nonce por requisição** (`src/proxy.ts` + `src/helpers/csp.ts`):
  scripts sem o nonce não executam, sem `'unsafe-inline'`. Por isso todas as
  páginas são renderizadas por requisição.
- ✅ Gravações de outro site recusadas; limite de requisições no login e nas gravações.
- ✅ Referências A1 validadas por whitelist e identidade da linha conferida antes de gravar.
- ✅ Firestore inacessível pelo navegador (`firestore.rules`).
- ✅ Demais cabeçalhos de segurança em `next.config.ts`; API sem cache.
- ✅ Mensagens de erro genéricas nas respostas; detalhes só nos logs, com CPF/e-mail mascarados.
- ✅ `localStorage` guarda **só preferências de interface**.
- 🔁 Rotacione o `JWT_SECRET` se suspeitar de exposição; isso invalida todas
  as sessões ativas.

````
`

---

## Como validar
```bash
pnpm verify
pnpm test:e2e
````

Teste manual antes do merge:

1. **CSP:** no DevTools, no cabeçalho `Content-Security-Policy` de uma página, o `script-src` deve trazer `'nonce-…'` e `'strict-dynamic'`. O console não deve mostrar violações de CSP nem erro na primeira tela; o script do tema roda antes da página aparecer.
2. **Revogação de sessão (com Redis):**

- Copie o cookie, clique em "Sair" e reenvie o cookie copiado: deve dar 401.
- Bloqueie um usuário logado: a próxima ação dele deve levar para o login.

Atenção: com o nonce, **todas as páginas passam a ser renderizadas a cada requisição**, porque uma página pré-renderizada não teria um nonce novo. As páginas são leves e quase todo o conteúdo carrega no navegador, então o custo deve ser pequeno.
