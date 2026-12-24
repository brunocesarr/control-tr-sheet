# Controle de ITR's

Painel administrativo interno para acompanhar a entrega de declarações do
**ITR — Imposto sobre a Propriedade Territorial Rural**.

Os dados vivem em uma planilha do Google Sheets (aba `Lista de ITR's`), que
continua sendo a fonte da verdade para a equipe contábil. Esta aplicação
oferece uma interface segura, filtrável e paginada sobre ela, com autenticação,
controle de acesso por papel, histórico de alterações e cópias de segurança.

---

## Índice

- [Funcionalidades](#funcionalidades)
- [Stack](#stack)
- [Arquitetura](#arquitetura)
- [Autenticação e autorização](#autenticação-e-autorização)
- [Começando](#começando)
- [Variáveis de ambiente](#variáveis-de-ambiente)
- [Configurando o Google Sheets](#configurando-o-google-sheets)
- [Configurando o login (Firebase)](#configurando-o-login-firebase)
- [Histórico, temporadas e cópias (Firestore)](#histórico-temporadas-e-cópias-firestore)
- [Trava de escrita (Upstash Redis)](#trava-de-escrita-upstash-redis)
- [Scripts](#scripts)
- [API](#api)
- [Deploy](#deploy)
- [Notas de segurança](#notas-de-segurança)

---

## Funcionalidades

- 🔐 Login por e-mail e senha via Firebase Auth, sem cadastro aberto
- 👥 Quem entra, e como admin, fica na aba "Usuários" da planilha, gerenciada
  pela tela `/users` (criar login, definir senha, bloquear, mudar papel)
- 📊 Visão geral (`/home`) com indicadores, progresso, ritmo e atividade recente
- 📋 Lista de registros (`/registros`) com busca por nome, CPF, CIB, imóvel e observações
- ✅ Alternância de status por linha, com atualização otimista e "Desfazer"
- ⚡ Ação em massa (até 500 linhas) que compara antes de gravar (economiza cota da API)
- 📄 Paginação com tamanho de página configurável e persistido
- 🇧🇷 Validação de CPF e CNPJ por dígito verificador, incluindo o CNPJ alfanumérico
- 🛡️ Gravação recusada se a linha da planilha mudou (inserções/ordenação feitas direto no Sheets)
- ➕ Inclusão de registros (no fim da planilha, no formato dela, recusando CPF/CNPJ + CIB repetidos) e exclusão com confirmação e "Desfazer"
- 📥 Importação de até 500 registros por CSV ou colando da planilha
- 🧬 Detecção de duplicados (mesmo CPF/CNPJ + CIB) com os campos divergentes
- 🏡 Agrupamento por produtor (CPF com vários imóveis), com seleção de todos
- 📅 Data da entrega (coluna opcional `DATA ENTREGA`), ritmo da temporada e prazo com alerta
- 🕓 Histórico de alterações (`/history`, no Firestore)
- 🗄️ Temporadas fechadas e cópias diárias da planilha (`/arquivo`, no Firestore)
- 🧾 Exportação em PDF e CSV (com proteção contra injeção de fórmula)
- 🔗 Filtro, busca e página na URL: links compartilháveis e botão voltar funcionando
- 📱 Instalável como app (PWA), com página "Sem conexão"; nenhum dado fica salvo no aparelho

### Instalar no celular

- **Android (Chrome/Edge):** menu ⋮ → "Instalar app" (ou "Adicionar à tela inicial").
- **iPhone (Safari):** compartilhar → "Adicionar à Tela de Início".

O app abre em tela cheia direto no painel. Segurando o ícone (Android) há
atalhos para "Pendentes" e "Histórico". O service worker (`public/sw.js`) só
mostra uma página de "Sem conexão": páginas e dados da planilha nunca são
guardados no aparelho.

---

## Stack

| Camada           | Tecnologia                               |
| ---------------- | ---------------------------------------- |
| Framework        | Next.js 16 (App Router) · React 19       |
| Linguagem        | TypeScript (strict)                      |
| Estilo           | Tailwind CSS v4                          |
| Autenticação     | Firebase Auth (plano Spark, grátis)      |
| Dados            | Google Sheets API (service account)      |
| Histórico/cópias | Cloud Firestore (REST, só no servidor)   |
| Trava de escrita | Upstash Redis (REST, opcional)           |
| Estado servidor  | TanStack React Query v5                  |
| Tokens           | `jose` (HS256)                           |
| Testes           | Vitest · Playwright                      |
| Pacotes          | pnpm (versão fixada em `packageManager`) |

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
proxy.ts  ← assinatura do cookie; gravações reconferem o acesso
↓
Route Handler  ← requireAdmin()
↓
Repository Google (server-only, service account)
↓
Google Sheets
```

`src/repositories/google.repository.ts` e `src/helpers/jwt.ts` importam
`server-only`. Qualquer tentativa de usá-los em um componente `'use client'`
quebra o build — é assim que garantimos que o segredo nunca vá para o browser.
O CI também confere que `JWT_SECRET` não aparece no bundle do cliente.

### Estrutura de pastas

```
src/
├─ app/                 rotas, layouts, route handlers
├─ components/          UI reutilizável
├─ configs/             env (client/server), Firebase, chaves de cache
├─ contexts/            useAuthContext, useSheetContext
├─ helpers/             jwt, sessão/papel, trava de escrita, regras de domínio
├─ hooks/               hooks de UI (persistência, atalhos, PDF…)
├─ interfaces/          tipos de domínio
├─ providers/           QueryProvider
├─ repositories/        acesso a dados (client, Google, Firestore)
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
└─ confere o e-mail na aba "Usuários" (ou em OWNER_EMAILS)
└─ assina nosso token HS256 com JWT_SECRET
└─ grava cookie httpOnly + secure + sameSite=lax
4. proxy.ts verifica a ASSINATURA em toda requisição protegida
```

Pontos importantes:

- **Ter conta no Firebase não dá acesso.** Só entra quem está na aba
  "Usuários" (e ativo) ou em `OWNER_EMAILS`.
- O papel vem da planilha, lido no servidor, **nunca** do corpo da
  requisição — portanto não é falsificável. A cada ~1 minuto o servidor
  reconfere a aba: bloquear alguém ou trocar o papel vale em seguida. Uma
  troca de papel reemite o cookie **sem** estender a sessão.
- **Falha segura nas gravações:** se a aba "Usuários" não puder ser lida
  (queda ou cota do Google), páginas e leituras continuam funcionando com o
  papel assinado no cookie, mas toda gravação em `/api/v1` responde `503`
  até a planilha voltar a responder. Assim, quem foi bloqueado não continua
  gravando durante uma falha. A exceção é `/api/v1/client-errors`.
- Os donos (`OWNER_EMAILS`) são sempre admin e não dependem da planilha, então
  ninguém consegue tirá-los do sistema editando a aba.
- `/home`, `/registros`, `/history`, `/users` e `/arquivo` exigem `admin`; a
  checagem acontece no `proxy.ts`, então usuários comuns são redirecionados
  para `/profile` antes de qualquer renderização.
- Os route handlers repetem `requireAdmin()` (defesa em profundidade).
- Gravações vindas de outro site são recusadas (`Origin` / `Sec-Fetch-Site`).
- O cookie é renovado automaticamente a cada 45 min enquanto a aba estiver
  aberta, e a sessão cai após 30 min sem atividade.

### Política de senha

Novas senhas precisam de **12 a 128 caracteres**, com letra maiúscula, letra
minúscula, número e **qualquer símbolo** (espaço incluído). Frases-senha e
senhas de gerenciadores são aceitas. Senhas existentes continuam valendo até
a próxima troca. A regra fica em `src/helpers/validators.ts` e é a mesma nas
telas e na API.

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
ausente ou se o `JWT_SECRET` tiver menos de 32 caracteres. Isso é intencional:
um deploy mal configurado falha imediatamente, em vez de silenciosamente
aceitar tokens inseguros.

---

## Variáveis de ambiente

Consulte [`.env.example`](./.env.example) para a lista completa e comentada
(com valores padrão e como gerar cada segredo).

| Variável                                  | Escopo   | Obrigatória | Na Vercel                  | Descrição                                                                                                    |
| ----------------------------------------- | -------- | :---------: | -------------------------- | ------------------------------------------------------------------------------------------------------------ |
| `NEXT_PUBLIC_FIREBASE_API_KEY`            | browser  |     ✅      | Dev · Preview · Prod       | `apiKey` do app web no Firebase (pública por natureza)                                                       |
| `NEXT_PUBLIC_FIREBASE_AUTH_DOMAIN`        | browser  |     ✅      | Dev · Preview · Prod       | `authDomain` do app web no Firebase                                                                          |
| `NEXT_PUBLIC_FIREBASE_PROJECT_ID`         | browser  |     ✅      | Dev · Preview · Prod       | `projectId` do Firebase; também valida o ID token no servidor                                                |
| `NEXT_PUBLIC_URL_AMBIENTE_SERVER`         | browser  |     ⬜      | —                          | URL absoluta da app para chamadas do servidor (padrão `VERCEL_URL` / localhost)                              |
| `NEXT_PUBLIC_AMBIENTE_TR_MANAGER_WEB_APP` | browser  |     ⬜      | —                          | Sufixo das chaves do localStorage por ambiente                                                               |
| `NEXT_PUBLIC_SEASON_DEADLINE`             | browser  |     ⬜      | —                          | Prazo da temporada (`AAAA-MM-DD`): contagem regressiva e alerta no painel                                    |
| `JWT_SECRET`                              | servidor |     ✅      | Dev · Preview · Prod       | Assina o cookie de sessão (HS256, ≥ 32 caracteres)                                                           |
| `SESSION_TTL_SECONDS`                     | servidor |     ⬜      | —                          | Duração da sessão (padrão `3600`)                                                                            |
| `OWNER_EMAILS`                            | servidor |     ⬜      | Dev · Preview · Prod       | E-mails dos donos, separados por vírgula: sempre admin                                                       |
| `FIREBASE_CLIENT_EMAIL`                   | servidor |     ⬜      | Preview · Prod (🔒 Secret) | `client_email` da service account do Firebase (tela Usuários, histórico e cópias)                            |
| `FIREBASE_PRIVATE_KEY`                    | servidor |     ⬜      | Preview · Prod (🔒 Secret) | `private_key` da mesma service account (`\n` literais)                                                       |
| `UPSTASH_REDIS_REST_URL`                  | servidor |     ⬜      | Preview · Prod             | Trava de escrita entre instâncias (também aceita `KV_REST_API_URL`)                                          |
| `UPSTASH_REDIS_REST_TOKEN`                | servidor |     ⬜      | Preview · Prod (🔒 Secret) | Token da trava (também aceita `KV_REST_API_TOKEN`)                                                           |
| `GOOGLE_SERVICE_SHEET_ID`                 | servidor |     ✅      | Dev · Preview · Prod       | ID da planilha                                                                                               |
| `GOOGLE_SERVICE_ACCOUNT_EMAIL`            | servidor |     ✅      | Dev · Preview · Prod       | E-mail da service account                                                                                    |
| `GOOGLE_PRIVATE_KEY`                      | servidor |     ✅      | Dev · Preview · Prod       | Chave privada PEM da service account (`\n` literais)                                                         |
| `GOOGLE_SHEET_TAB_NAME`                   | servidor |     ⬜      | Preview · Prod             | Nome da aba (padrão `Lista de ITR's`)                                                                        |
| `GOOGLE_SHEET_USERS_TAB_NAME`             | servidor |     ⬜      | —                          | Aba de usuários com acesso (padrão `Usuários`; criada no 1º login)                                           |
| `GOOGLE_SHEET_HISTORY_TAB_NAME`           | servidor |     ⬜      | —                          | Aba do histórico antigo (padrão `Histórico`). Com o Firestore, é copiada uma vez e não recebe mais gravações |
| `GOOGLE_SHEET_STATUS_DONE`                | servidor |     ⬜      | Preview · Prod             | Texto de STATUS entregue (padrão `ENTREGUE`)                                                                 |
| `GOOGLE_SHEET_STATUS_PENDING`             | servidor |     ⬜      | Preview · Prod             | Texto de STATUS pendente (padrão `NÃO ENTREGUE`)                                                             |
| `GOOGLE_SHEET_STATUS_WRITE_MODE`          | servidor |     ⬜      | Preview · Prod             | `auto` \| `boolean` \| `text` (padrão `auto`)                                                                |
| `_APP_ENV`                                | —        |     ⬜      | Prod                       | Rótulo do ambiente; não é lido pelo código                                                                   |

> `NEXT_PUBLIC_STORAGE_OBFUSCATION_KEY` foi **removida**: o `localStorage`
> guarda só preferências de interface, em JSON simples. Pode apagá-la da Vercel.

Na Vercel também existe `ENABLE_EXPERIMENTAL_COREPACK=1`, usada só no build
para o Corepack ativar a versão do pnpm definida em `packageManager`.

### Baixando as variáveis da Vercel

```
bash
npx vercel link --project control-tr-sheet
npx vercel env pull --environment=production .env.vercel
```

Variáveis do tipo **Secret** (🔒 na tabela) não podem ser baixadas: o CLI
grava `[SENSITIVE]` no lugar. Para desenvolvimento local, gere valores próprios
(`JWT_SECRET`) ou deixe em branco as opcionais. Algumas variáveis existem só
em Preview/Production, por isso use `--environment=production` em vez do padrão
(`development`).

---

## Configurando o Google Sheets

1. No Google Cloud Console, crie um projeto e habilite a **Google Sheets API**.
2. Crie uma **service account** e gere uma chave JSON.
3. Copie `client_email` → `GOOGLE_SERVICE_ACCOUNT_EMAIL` e `private_key` →
   `GOOGLE_PRIVATE_KEY`.
4. **Compartilhe a planilha** com o `client_email` como **Editor**. Sem esse
   passo a API devolve 403.
5. Copie o id da planilha da URL → `GOOGLE_SERVICE_SHEET_ID`.

### Colunas

Os cabeçalhos são resolvidos de forma **insensível a maiúsculas, acentos,
pontuação e espaços múltiplos**. Todas estas grafias apontam para a mesma
coluna:

```
text
OBSERVAÇÕES  ·  Observações  ·  observacoes  ·  OBSERVACOES
IMOVEL RURAL ·  Imóvel Rural ·  imóvel rural ·  Imovel  Rural
```

Cabeçalhos atuais da planilha:

| Coluna | Cabeçalho      | Campo                |
| :----: | -------------- | -------------------- |
|   A    | `Coluna 1`     | _(ignorada)_         |
|   B    | `STATUS`       | `hasDone` / `status` |
|   C    | `CPF`          | `cpf`                |
|   D    | `NOME`         | `name`               |
|   E    | `CIB`          | `cib`                |
|   F    | `IMOVEL RURAL` | `imovelRural`        |
|   G    | `OBSERVAÇÕES`  | `observations`       |

> ⚠️ **A letra de cada coluna NÃO é fixa no código.** Ela é derivada da linha
> de cabeçalho em tempo de execução (`HeaderResolver`). Reordenar ou renomear
> colunas na planilha não exige alteração no código — apenas garanta que os
> cabeçalhos continuem reconhecíveis (`STATUS`, `ENTREGUE`, `SITUAÇÃO`…).

Para aceitar novas grafias, edite `COLUMN_ALIASES` em
[`src/helpers/sheet-headers.ts`](./src/helpers/sheet-headers.ts) — nenhuma
outra camada precisa mudar.

#### Coluna opcional: data da entrega

Crie uma coluna com o cabeçalho `DATA ENTREGA` (também aceita `Data da
entrega`, `Entregue em`…) em qualquer posição para ativar:

- **Carimbo automático:** ao marcar um registro como entregue, o app grava a
  data de hoje (horário de Brasília) como data de verdade (`dd/mm/aaaa`). Ao
  voltar para pendente, a data é apagada. Reenviar "entregue" não muda a data
  original. Datas digitadas à mão (`dd/mm/aaaa` ou `aaaa-mm-dd`) também são lidas.
- **Ritmo da temporada:** o painel mostra as entregas por semana (últimas 8
  semanas) e a data prevista de conclusão no ritmo atual.
- **Data na exportação CSV** e em cada registro entregue.

Sem a coluna, nada disso aparece e o resto funciona como antes. Registros já
entregues antes da coluna existir ficam sem data.

### Valores de status

A coluna `STATUS` pode conter caixa de seleção (`TRUE`/`FALSE`) ou texto livre.
São reconhecidos automaticamente:

| Interpretado como entregue                                  | Interpretado como pendente                                                                |
| ----------------------------------------------------------- | ----------------------------------------------------------------------------------------- |
| `TRUE`, `1`, `SIM`, `S`, `X`, `OK`, `ENTREGUE`, `CONCLUÍDO` | `FALSE`, `0`, vazio, `-`, `NÃO`, `N`, `NÃO ENTREGUE`, `PENDENTE`, `EM ABERTO`, `ATRASADO` |

Ao gravar, o formato original da célula é preservado: uma caixa de seleção
recebe booleano, uma coluna de texto recebe `GOOGLE_SHEET_STATUS_DONE` /
`GOOGLE_SHEET_STATUS_PENDING`. Além disso,
`assertRangeTargetsStatusColumn()` bloqueia qualquer escrita fora da coluna de
status resolvida.

### Proteções de escrita

- **Identidade da linha:** cada linha tem um `rowKey` (hash de CPF/CNPJ + CIB,
  ou do nome). Antes de gravar, o servidor relê a linha e confere o hash; se
  alguém ordenou ou apagou linhas direto no Sheets, a gravação é recusada com
  `409` e nada é escrito.
- **Fórmulas:** nome, imóvel e observações não podem começar com `=`; no CSV
  exportado, valores iniciados por `= + - @` recebem um apóstrofo.
- **Lotes tudo ou nada:** a ação em massa grava numa única chamada; se uma
  linha falhar a conferência, nenhuma é gravada.

---

## Configurando o login (Firebase)

Uma vez, no [Console do Firebase](https://console.firebase.google.com):

1. **Authentication → Sign-in method:** ative **E-mail/senha**.
2. **Authentication → Settings → User actions:** desmarque **Enable create
   (sign-up)**. Assim só o admin cria contas. (Mesmo sem isso, uma conta criada
   por fora não entra: falta a linha na aba "Usuários".)
3. **Authentication → Settings → Authorized domains:** confira `localhost` e
   adicione o domínio de produção.
4. Copie `apiKey`, `authDomain` e `projectId` do app web (**Project settings →
   Your apps**) para as variáveis `NEXT_PUBLIC_FIREBASE_*`.
5. **Project settings → Service accounts → Generate new private key:** copie
   `client_email` e `private_key` para `FIREBASE_CLIENT_EMAIL` e
   `FIREBASE_PRIVATE_KEY`. É o que permite à tela **Usuários** criar logins e
   definir senhas, e ao servidor gravar histórico e cópias no Firestore.

### Dando acesso a alguém

Pela tela **Usuários** (menu Administração, só para admin):

- **Novo usuário:** e-mail, nome, papel e uma senha inicial (já vem gerada).
  Ao criar, a tela mostra o texto pronto para enviar à pessoa, com endereço,
  e-mail e senha. Peça que ela troque a senha em **Perfil → Segurança**.
- **Esqueceu a senha?** Menu da pessoa → **Definir nova senha**. Não há
  recuperação por e-mail.
- **Bloquear / Desbloquear**, **Tornar administrador / usuário** e **Remover**
  valem em até 1 minuto, inclusive para quem está com o app aberto.
- O dono (`OWNER_EMAILS`) não pode ser alterado pela tela, e ninguém consegue
  bloquear, remover ou rebaixar a si mesmo.

Por baixo, a tela escreve na aba **Usuários** da planilha (que também pode ser
editada à mão) e no Firebase:

| E-mail           | Nome   | Papel         | Ativo |
| ---------------- | ------ | ------------- | ----- |
| fulano@gmail.com | Fulano | Usuário       | Sim   |
| ciclano@x.com.br |        | Administrador | Não   |

- **Papel:** começando com `Admin` (ex.: `Administrador`) vê o painel; qualquer
  outro valor só o perfil.
- **Ativo:** vazio ou `Sim` libera; `Não`, `Falso`, `0`, `Inativo`,
  `Bloqueado` ou `Desativado` bloqueiam. Se o e-mail aparecer em mais de uma
  linha, basta uma bloqueada para bloquear.
- Uma linha digitada à mão sem login no Firebase aparece na tela como
  **Sem login**: use **Criar login** no menu dela.

---

## Histórico, temporadas e cópias (Firestore)

Com `FIREBASE_CLIENT_EMAIL` e `FIREBASE_PRIVATE_KEY` configuradas, o servidor
usa o Cloud Firestore do mesmo projeto (habilite-o no Console):

| Coleção   | Conteúdo                                                                    |
| --------- | --------------------------------------------------------------------------- |
| `history` | Uma entrada por alteração: data (Brasília), quem, ação, linha, antes/depois |
| `seasons` | Foto completa da planilha ao **fechar uma temporada**                       |
| `backups` | Cópia diária, feita no primeiro acesso do dia e mantida por 30 dias         |

As fotos são divididas em blocos de 500 linhas (subcoleção `chunks`) por causa
do limite de 1 MiB por documento. Fechar uma temporada grava a foto **antes**
de voltar os status para "não entregue".

As regras em `firestore.rules` **negam todo acesso pelo navegador**; só o
servidor, com a service account, lê e grava. Publique-as com
`firebase deploy --only firestore:rules`.

Sem a service account, o histórico volta a ser gravado na aba `Histórico` da
planilha, e temporadas e cópias ficam indisponíveis.

---

## Trava de escrita (Upstash Redis)

A Vercel roda várias instâncias em paralelo. Para que duas gravações não se
intercalem na planilha, o servidor usa uma trava no Redis (`SET NX PX` pela
API REST da Upstash, sem SDK):

- **Sem Redis configurado:** as gravações são ordenadas só dentro de cada
  instância; a conferência de identidade da linha continua protegendo.
- **Redis configurado mas fora do ar:** a gravação é **recusada** (`503`).
  Recusar é recuperável; uma planilha corrompida não é.

Pela integração Upstash da Vercel, as variáveis `KV_REST_API_URL` /
`KV_REST_API_TOKEN` já são reconhecidas.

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

- [0001 · Dependência do plano gratuito do Appwrite](./docs/decisoes/0001-dependencia-do-appwrite.md):
  substituída pela 0002.
- [0002 · Login com Firebase Auth e acesso pela planilha](./docs/decisoes/0002-login-com-firebase.md).
- [0003 · Histórico de alterações no Firestore](./docs/decisoes/0003-historico-no-firestore.md).
- [0004 · Temporadas fechadas e cópias diárias no Firestore](./docs/decisoes/0004-temporadas-e-copias.md).

### Monitoramento de erros

Erros viram uma linha JSON nos logs do servidor (Vercel → projeto → **Logs**):

| Evento         | Origem                                                                    |
| -------------- | ------------------------------------------------------------------------- |
| `server-error` | Qualquer erro capturado pelo Next.js no servidor (`onRequestError`)       |
| `client-error` | Erros no navegador: exceções, telas de erro e falhas 5xx/de rede nas APIs |
| `user-admin`   | Ações na tela Usuários (quem fez, qual ação; sem e-mail nem senha)        |

Para ver só esses, busque por `"event":"client-error"` ou `"event":"server-error"`.
Cada linha traz a rota (sem query string), a mensagem e, no navegador, o id do
usuário no Firebase (uid). CPF/CNPJ e e-mails são mascarados antes de sair do
navegador e de novo no servidor (`src/helpers/error-report.ts`). Erros 4xx
esperados (validação, linha alterada, sessão expirada) não são reportados.

Para receber **alertas** (e-mail/Slack), configure no painel da Vercel um alerta
ou um log drain sobre esses eventos, ou troque o envio por um serviço como o
Sentry: o ponto único é `reportClientError` + `onRequestError`.

Para monitores de disponibilidade, use `GET /api/v1/health` (público, não
expõe nada além de um booleano).

### Testes de ponta a ponta

`pnpm test:e2e` compila o app em `.next-e2e`, sobe na porta 3200 e roda
`e2e/*.spec.ts` no Chrome instalado, em tela de celular (Pixel 7) e de desktop.
Cobre visão geral, registros, inclusão e edição, importação, duplicados,
histórico, temporadas e cópias, usuários, perfil, navegação e monitoramento.

**Não toca na planilha nem no Firebase reais:** a planilha é simulada no
navegador (`e2e/fixtures.ts`), o servidor recebe credenciais falsas
(`e2e/env.ts`, que têm prioridade sobre o `.env`) e qualquer chamada de API
sem simulação, inclusive ao Firebase, é bloqueada e reprova o teste. Use
`pnpm test:e2e --ui` para depurar.

---

## API

Todas as rotas exigem o cookie de sessão, exceto `auth/session` e `health`.
As rotas de planilha, histórico, arquivo e usuários exigem `admin`.

| Método                              | Rota                                | Corpo / parâmetros                                           |
| ----------------------------------- | ----------------------------------- | ------------------------------------------------------------ |
| `GET` · `POST` · `DELETE`           | `/api/v1/auth/session`              | `POST { idToken }`                                           |
| `GET` · `HEAD`                      | `/api/v1/health`                    | —                                                            |
| `GET`                               | `/api/v1/sheet`                     | —                                                            |
| `PATCH`                             | `/api/v1/sheet`                     | `{ cellRange, rowKey, hasDone }`                             |
| `POST`                              | `/api/v1/sheet`                     | `{ cpf, name, cib?, imovelRural?, observations?, hasDone? }` |
| `DELETE`                            | `/api/v1/sheet`                     | `{ cellRange, rowKey }`                                      |
| `POST`                              | `/api/v1/sheet/update-all-status`   | `{ hasDone, targets? }` (até 500 alvos)                      |
| `PATCH`                             | `/api/v1/sheet/record`              | `{ cellRange, rowKey, cpf, name, cib?, imovelRural? }`       |
| `PATCH`                             | `/api/v1/sheet/observations`        | `{ cellRange, rowKey, observations }`                        |
| `POST`                              | `/api/v1/sheet/import`              | `{ records: [...] }` (até 500)                               |
| `GET`                               | `/api/v1/history`                   | `?limit=1–1000&rowKey=&from=AAAA-MM-DD&to=AAAA-MM-DD`        |
| `GET` · `POST`                      | `/api/v1/archive/{seasons,backups}` | `POST seasons { label }` (2–60 caracteres)                   |
| —                                   | `/api/v1/archive/{kind}/{id}`       | operações sobre uma foto específica                          |
| `GET` · `POST` · `PATCH` · `DELETE` | `/api/v1/users`                     | veja `src/app/api/v1/users/route.ts`                         |
| `POST`                              | `/api/v1/client-errors`             | relatório de erro (até 8 KB)                                 |

Códigos: `400` payload inválido · `401` sem sessão · `403` sem permissão ou
requisição de outro site · `409` linha alterada na planilha ou registro
duplicado · `413` corpo grande demais · `503` trava de escrita indisponível ou
acesso não confirmado (tente de novo; veja `Retry-After`) · `500` erro interno
(mensagem genérica, sem detalhes internos).

---

## Deploy

Recomendado: **Vercel**.

1. Importe o repositório.
2. Cadastre as variáveis em _Settings → Environment Variables_. No
   `GOOGLE_PRIVATE_KEY` e no `FIREBASE_PRIVATE_KEY`, cole a chave com `\n`
   literais.
3. (Recomendado) Adicione a integração **Upstash Redis** para a trava de escrita.
4. Faça o deploy. Se algo estiver faltando, o build falha com a mensagem
   `[env] Missing or invalid required environment variable: …`.

---

## Notas de segurança

- ✅ Cookie de sessão `httpOnly`, `secure`, `sameSite=lax` — inacessível a JS.
- ✅ Assinatura verificada com `jose` e algoritmo fixado em `HS256`.
- ✅ Papel reconferido na planilha a cada ~1 min; gravações falham fechado.
- ✅ Gravações de outro site recusadas (`Origin` / `Sec-Fetch-Site`).
- ✅ Referências A1 validadas por whitelist e identidade da linha conferida antes de gravar.
- ✅ Firestore inacessível pelo navegador (`firestore.rules`).
- ✅ Cabeçalhos de segurança e CSP em `next.config.ts`; API sem cache.
- ✅ Mensagens de erro genéricas nas respostas; detalhes só nos logs, com CPF/e-mail mascarados.
- ✅ `localStorage` guarda **só preferências de interface**. Nada de credenciais
  ou dados pessoais; chaves antigas que guardavam dados da planilha são
  apagadas automaticamente.
- 🔁 Rotacione o `JWT_SECRET` se suspeitar de exposição; isso invalida todas
  as sessões ativas.

````
`

---

## Como validar
```bash
pnpm verify                                    # lint, tipos, formatação e testes de unidade
pnpm test:e2e                                  # Playwright
git grep -n "8 a 16\|16 caracteres" -- src     # sobras de texto da regra antiga
````

O último comando importa porque não consegui listar as pastas `src/components/users` e `src/components/profile`. Se algum modal tiver a regra antiga escrita à mão, ele aparece aí. O checklist do perfil usa `describePasswordRules` e se atualiza sozinho.

**O que muda para quem usa o app:**

- **Senhas:** a regra nova só vale para senhas novas. Ninguém precisa trocar a senha atual.
- **Instabilidade da planilha:** se o Google Sheets falhar, o painel continua abrindo, mas gravações respondem com o aviso _"Não foi possível confirmar seu acesso agora…"_ em vez de liberar quem foi bloqueado.
- **Leituras extras da aba Usuários:** na Vercel, o `proxy.ts` pode rodar num servidor diferente das rotas da API. Nesse caso, cada um guarda a lista de usuários em memória separadamente, e a aba pode ser lida no máximo uma vez a mais por minuto em cada um.
- **Avisos de erro 503:** esses 503 vão aparecer no `client-error`, porque o Axios reporta todo erro 5xx. Se virar ruído, dá para ignorar o 503 com `Retry-After` no interceptor.

## Próximo passo: Sprint 2 (P1, P6, S5, P4)

Essa sprint mexe no núcleo de leitura e escrita da planilha (`google.repository.ts`, `useSheetContext.tsx`, `history.firestore.ts`, `firestore.ts` e as rotas da API). Como você pediu arquivos completos, preciso ler cada um deles inteiro antes de alterar, para não perder lógica existente. Responda **"continue"** que eu começo pela P1 (cache da planilha no Redis com número de revisão) junto com a P6 (atualização leve no cliente), que dependem uma da outra.
