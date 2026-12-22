# Controle de ITR's

Painel administrativo interno para acompanhar a entrega de declarações do
**ITR — Imposto sobre a Propriedade Territorial Rural**.

Os dados vivem em uma planilha do Google Sheets (aba `Lista de ITR's`), que
continua sendo a fonte da verdade para a equipe contábil. Esta aplicação
oferece uma interface segura, filtrável e paginada sobre ela, com autenticação
e controle de acesso por função.

---

## Índice

- [Funcionalidades](#funcionalidades)
- [Stack](#stack)
- [Arquitetura](#arquitetura)
- [Autenticação e autorização](#autenticação-e-autorização)
- [Começando](#começando)
- [Variáveis de ambiente](#variáveis-de-ambiente)
- [Configurando o Google Sheets](#configurando-o-google-sheets)
- [Configurando o Appwrite](#configurando-o-appwrite)
- [Scripts](#scripts)
- [API](#api)
- [Deploy](#deploy)
- [Notas de segurança](#notas-de-segurança)

---

## Funcionalidades

- 🔐 Login, cadastro e gestão de perfil via Appwrite
- 👥 Controle de acesso por função (label `admin` no Appwrite)
- 📊 Tabela de ITRs com busca por nome, CPF, CIB, imóvel e observações
- ✅ Alternância de status por linha, com atualização otimista
- ⚡ Ação em massa que compara antes de gravar (economiza cota da API)
- 📄 Paginação com tamanho de página configurável e persistido
- 🇧🇷 Interface em português, com validação de CPF por dígito verificador
- 🛡️ Gravação recusada se a linha da planilha mudou (inserções/ordenação feitas direto no Sheets)
- 🕓 Histórico de alterações (aba "Histórico" na planilha + página `/history`)
- ↩️ "Desfazer" nas edições do dia a dia e confirmação nas ações destrutivas
- 🏡 Agrupamento por produtor (CPF com vários imóveis), com seleção de todos
- 📅 Data da entrega (coluna opcional `DATA ENTREGA`), ritmo da temporada e prazo com alerta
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

| Camada          | Tecnologia                          |
| --------------- | ----------------------------------- |
| Framework       | Next.js 16 (App Router) · React 19  |
| Linguagem       | TypeScript (strict)                 |
| Estilo          | Tailwind CSS v4                     |
| Autenticação    | Appwrite Cloud                      |
| Dados           | Google Sheets API (service account) |
| Estado servidor | TanStack React Query v5             |
| Tokens          | `jose` (HS256, compatível com Edge) |
| Testes          | Vitest · Playwright                 |

---

## Arquitetura

Separação em camadas — cada uma só conhece a camada imediatamente abaixo:

```
text
Componente (client)
↓
Context  (React Query: cache, filtro, paginação)
↓
Service  (regra de apresentação, ordenação)
↓
Repository client (Axios)
↓  HTTP + cookie httpOnly
Route Handler  ← requireAdmin()
↓
Repository Google (server-only, service account)
↓
Google Sheets
```

`src/repositories/google.repository.ts` e `src/helpers/jwt.ts` importam
`server-only`. Qualquer tentativa de usá-los em um componente `'use client'`
quebra o build — é assim que garantimos que o segredo nunca vá para o browser.

### Estrutura de pastas

```
text
src/
├─ app/                 rotas, layouts, route handlers
├─ components/          UI reutilizável
├─ configs/             env (client/server), Appwrite, chaves de cache
├─ contexts/            AuthProvider, SheetProvider
├─ helpers/             jwt (server), validators (puro), utils
├─ interfaces/          tipos de domínio
├─ providers/           QueryProvider
├─ repositories/        acesso a dados (client + Google)
├─ services/            regras de aplicação
└─ middleware.ts        proteção de rota na borda
```

---

## Autenticação e autorização

O fluxo é um handshake em duas etapas. **O browser nunca assina um token e
nunca lê o cookie de sessão.**

```
text
1. account.createEmailPasswordSession(email, senha)  → Appwrite valida
2. account.createJWT()                               → JWT curto do Appwrite
3. POST /api/v1/auth/session { jwt }
└─ servidor chama o Appwrite com o JWT e obtém o usuário autoritativo
└─ assina nosso token HS256 com JWT_SECRET
└─ grava cookie httpOnly + secure + sameSite=lax
4. middleware.ts verifica a ASSINATURA em toda requisição protegida
```

Pontos importantes:

- A label `admin` é lida do registro devolvido pelo Appwrite, **nunca** do
  corpo da requisição — portanto não é falsificável.
- `/home` exige `admin`; a checagem acontece no middleware, então usuários
  comuns são redirecionados para `/profile` antes de qualquer renderização.
- Os route handlers repetem `requireAdmin()` (defesa em profundidade).
- O cookie é renovado automaticamente a cada 45 min enquanto a aba estiver
  aberta.

---

## Começando

**Pré-requisitos:** Node 26 (veja `.nvmrc`), uma conta Appwrite Cloud e uma service
account do Google Cloud com a Sheets API habilitada.

```
bash
git clone https://github.com/brunocesarr/control-tr-sheet.git
cd control-tr-sheet

npm ci
cp .env.example .env         # preencha os valores

npm run dev                  # http://localhost:3000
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

| Variável                                  | Escopo   | Obrigatória | Na Vercel                  | Descrição                                                                       |
| ----------------------------------------- | -------- | :---------: | -------------------------- | ------------------------------------------------------------------------------- |
| `NEXT_PUBLIC_APPWRITE_ENDPOINT`           | browser  |     ⬜      | —                          | Endpoint do Appwrite (padrão `https://cloud.appwrite.io/v1`)                    |
| `NEXT_PUBLIC_APP_WRITE_PROJECT_ID`        | browser  |     ✅      | Dev · Preview · Prod       | ID do projeto no Appwrite                                                       |
| `NEXT_PUBLIC_URL_AMBIENTE_SERVER`         | browser  |     ⬜      | —                          | URL absoluta da app para chamadas do servidor (padrão `VERCEL_URL` / localhost) |
| `NEXT_PUBLIC_AMBIENTE_TR_MANAGER_WEB_APP` | browser  |     ⬜      | —                          | Sufixo das chaves do localStorage por ambiente                                  |
| `NEXT_PUBLIC_STORAGE_OBFUSCATION_KEY`     | browser  |     ⬜      | Preview · Prod (🔒 Secret) | Chave de obfuscação do localStorage (padrão `control-tr-sheet`)                 |
| `NEXT_PUBLIC_SEASON_DEADLINE`             | browser  |     ⬜      | —                          | Prazo da temporada (`AAAA-MM-DD`): contagem regressiva e alerta no painel       |
| `JWT_SECRET`                              | servidor |     ✅      | Dev · Preview · Prod       | Assina o cookie de sessão (HS256, ≥ 32 caracteres)                              |
| `SESSION_TTL_SECONDS`                     | servidor |     ⬜      | —                          | Duração da sessão (padrão `3600`)                                               |
| `CRON_SECRET`                             | servidor |     ✅      | Preview · Prod (🔒 Secret) | Protege `/api/v1/cron/*` (≥ 16 caracteres)                                      |
| `APPWRITE_API_KEY`                        | servidor |     ⬜      | Preview · Prod (🔒 Secret) | API key Appwrite com escopo `health.read` (keep-alive)                          |
| `GOOGLE_SERVICE_SHEET_ID`                 | servidor |     ✅      | Dev · Preview · Prod       | ID da planilha                                                                  |
| `GOOGLE_SERVICE_ACCOUNT_EMAIL`            | servidor |     ✅      | Dev · Preview · Prod       | E-mail da service account                                                       |
| `GOOGLE_PRIVATE_KEY`                      | servidor |     ✅      | Dev · Preview · Prod       | Chave privada PEM da service account (`\n` literais)                            |
| `GOOGLE_SHEET_TAB_NAME`                   | servidor |     ⬜      | Preview · Prod             | Nome da aba (padrão `Lista de ITR's`)                                           |
| `GOOGLE_SHEET_HISTORY_TAB_NAME`           | servidor |     ⬜      | —                          | Aba do histórico de alterações (padrão `Histórico`; criada na 1ª alteração)     |
| `GOOGLE_SHEET_STATUS_DONE`                | servidor |     ⬜      | Preview · Prod             | Texto de STATUS entregue (padrão `ENTREGUE`)                                    |
| `GOOGLE_SHEET_STATUS_PENDING`             | servidor |     ⬜      | Preview · Prod             | Texto de STATUS pendente (padrão `NÃO ENTREGUE`)                                |
| `GOOGLE_SHEET_STATUS_WRITE_MODE`          | servidor |     ⬜      | Preview · Prod             | `auto` \| `boolean` \| `text` (padrão `auto`)                                   |
| `_APP_ENV`                                | —        |     ⬜      | Prod                       | Rótulo do ambiente; não é lido pelo código                                      |

Na Vercel também existe `ENABLE_EXPERIMENTAL_COREPACK=1`, usada só no build
para o Corepack ativar a versão do pnpm definida em `packageManager`.

### Baixando as variáveis da Vercel

```bash
npx vercel link --project control-tr-sheet
npx vercel env pull --environment=production .env.vercel
```

Variáveis do tipo **Secret** (🔒 na tabela) não podem ser baixadas: o CLI
grava `[SENSITIVE]` no lugar. Para desenvolvimento local, gere valores próprios
(`CRON_SECRET`) ou deixe em branco as opcionais. Algumas variáveis existem só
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

> ⚠️ **A letra da coluna de STATUS NÃO é fixa no código.** Ela é derivada da
> linha de cabeçalho em tempo de execução (`HeaderResolver`). Reordenar ou
> renomear colunas na planilha não exige alteração no código — apenas garanta
> que o cabeçalho de status continue reconhecível (`STATUS`, `ENTREGUE`,
> `SITUAÇÃO`…). Uma versão anterior assumia a coluna `F` e teria sobrescrito
> todos os nomes de imóveis rurais.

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

Para aceitar novas grafias, edite `COLUMN_ALIASES` em
[`src/helpers/sheet-headers.ts`](./src/helpers/sheet-headers.ts) — nenhuma
outra camada precisa mudar.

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

```
`

---

# ✅ What This Buys You

| Before | After |
|---|---|
| `STATUS_COLUMN = 'F'` — **would corrupt `IMOVEL RURAL`** | Column letter derived from header index at runtime |
| `row.get('Imóvel Rural')` → `undefined` | Accent-insensitive match finds `IMOVEL RURAL` |
| `row.get('hasDone')` → `undefined` (column doesn't exist) | `STATUS` resolved via alias list |
| Renaming a header silently returns blanks | Missing required column throws with the full header list |
| A stray `cellRange` could write anywhere | `assertRangeTargetsStatusColumn()` rejects it |
| Boolean written into a text column | Cell type preserved via `detectWriteFormat()` |

Run `npm run test:run` — the header tests assert against your exact `_headerValues` array, so they'll catch any future sheet reshuffle in CI rather than in production.

One thing worth confirming: **is `STATUS` a checkbox or text in the sheet?** Click a cell in column B — if it shows a tickbox, `auto` mode will write booleans; if it shows `ENTREGUE`, it writes text. Either works, but knowing tells you whether the `GOOGLE_SHEET_STATUS_*` labels matter for you.

Want me to add a `scripts/inspect-sheet.ts` one-off that prints the resolved header→column map plus a sample of parsed rows, so you can verify the mapping without booting the whole app?

---

## Configurando o Appwrite

1. Crie um projeto no Appwrite Cloud.
2. Em **Settings → Platforms**, adicione uma _Web App_ com os hostnames
   `localhost` e o domínio de produção.
3. Habilite o provedor **Email/Password** em _Auth_.
4. Para conceder acesso ao dashboard, adicione a label `admin` ao usuário em
   _Auth → Users → (usuário) → Labels_.

---

## Scripts

| Comando              | Descrição                               |
| -------------------- | --------------------------------------- |
| `npm run dev`        | Servidor de desenvolvimento (Turbopack) |
| `npm run build`      | Build de produção                       |
| `npm start`          | Servidor de produção                    |
| `npm run lint`       | ESLint                                  |
| `npm run typecheck`  | `tsc --noEmit`                          |
| `npm run format`     | Verifica formatação                     |
| `npm run format:fix` | Corrige formatação                      |
| `npm test`           | Vitest em modo watch                    |
| `npm run test:run`   | Vitest com cobertura                    |
| `npm run verify`     | Roda tudo (usado no CI)                 |
| `pnpm test:e2e`      | Testes de ponta a ponta (Playwright)    |

### Decisões em aberto

- [0001 · Dependência do plano gratuito do Appwrite](./docs/decisoes/0001-dependencia-do-appwrite.md):
  projetos Free sem atividade por 7 dias são pausados e, após 90 dias pausados,
  apagados.

### Monitoramento de erros

Erros viram uma linha JSON nos logs do servidor (Vercel → projeto → **Logs**):

| Evento         | Origem                                                                       |
| -------------- | ---------------------------------------------------------------------------- |
| `server-error` | Qualquer erro capturado pelo Next.js no servidor (`onRequestError`)          |
| `client-error` | Erros no navegador: exceções, telas de erro e falhas 5xx/de rede nas APIs    |

Para ver só esses, busque por `"event":"client-error"` ou `"event":"server-error"`.
Cada linha traz a rota (sem query string), a mensagem e, no navegador, o id do
usuário no Appwrite. CPF/CNPJ e e-mails são mascarados antes de sair do
navegador e de novo no servidor (`src/helpers/error-report.ts`). Erros 4xx
esperados (validação, linha alterada, sessão expirada) não são reportados.

Para receber **alertas** (e-mail/Slack), configure no painel da Vercel um alerta
ou um log drain sobre esses eventos, ou troque o envio por um serviço como o
Sentry: o ponto único é `reportClientError` + `onRequestError`.

### Testes de ponta a ponta

`pnpm test:e2e` compila o app em `.next-e2e`, sobe na porta 3200 e roda
`e2e/*.spec.ts` no Chrome instalado, em tela de celular (Pixel 7) e de desktop.
Cobre: marcar e desfazer, linha alterada na planilha (409), observação com
confirmação, agrupamento por produtor com ação em massa, filtro na URL com
botão voltar, redirecionamento para o login, histórico e manifest.

**Não toca na planilha nem no Appwrite reais:** a planilha e o Appwrite são
simulados no navegador (`e2e/fixtures.ts`), o servidor recebe credenciais
falsas (`e2e/env.ts`, que têm prioridade sobre o `.env`) e qualquer chamada de
API sem simulação é bloqueada e reprova o teste. Use `pnpm test:e2e --ui` para
depurar.

---

## API

Todas as rotas exigem o cookie de sessão. Rotas de planilha exigem `admin`.

| Método   | Rota                              | Corpo                    | Resposta                 |
| -------- | --------------------------------- | ------------------------ | ------------------------ |
| `POST`   | `/api/v1/auth/session`            | `{ jwt }`                | `{ user, expiresAt }`    |
| `DELETE` | `/api/v1/auth/session`            | —                        | `{ message }`            |
| `GET`    | `/api/v1/sheet`                   | —                        | `SheetRowData[]`         |
| `PATCH`  | `/api/v1/sheet`                   | `{ cellRange, hasDone }` | `{ cellRange, hasDone }` |
| `POST`   | `/api/v1/sheet/update-all-status` | `{ hasDone }`            | `{ updated, skipped }`   |

Códigos: `400` payload inválido · `401` sem sessão · `403` sem permissão ·
`500` erro interno (mensagem genérica, sem detalhes internos).

---

## Deploy

Recomendado: **Vercel**.

1. Importe o repositório.
2. Cadastre todas as variáveis em _Settings → Environment Variables_. No
   `GOOGLE_PRIVATE_KEY`, cole a chave com `\n` literais.
3. Faça o deploy. Se algo estiver faltando, o build falha com a mensagem
   `[env] Missing or invalid required environment variable: …`.

---

## Notas de segurança

- ✅ Cookie de sessão `httpOnly`, `secure`, `sameSite=lax` — inacessível a JS.
- ✅ Assinatura verificada com `jose` e algoritmo fixado em `HS256`.
- ✅ Referências A1 validadas por whitelist antes de ir para a planilha.
- ✅ Mensagens de erro genéricas nas respostas; detalhes só nos logs.
- ⚠️ `localStorage.service.ts` faz **obfuscação**, não criptografia — a chave
  está no bundle. Nunca guarde credenciais ou dados pessoais ali.
- 🔁 Rotacione o `JWT_SECRET` se suspeitar de exposição; isso invalida todas
  as sessões ativas.

> **Migrando de uma versão anterior a 0.2.0?** Os tokens antigos eram
> assinados com segredo vazio e serão rejeitados. Todos os usuários precisarão
> fazer login novamente — comportamento esperado e desejável.

```

`

---

# 🧹 Cleanup Commands

```bash
# Priority #7 — remove the unused create-next-app assets
git rm public/next.svg public/vercel.svg public/window.svg public/file.svg public/globe.svg

# Keep one lockfile only (npm chosen to match packageManager + CI cache)
git rm yarn.lock

# Swap dependencies
npm uninstall jwt-simple jwt-decode js-cookie @types/js-cookie
npm install jose
npm install -D vitest @vitest/coverage-v8 @types/node

# Verify everything
npm run verify
```

Add to `.gitignore` if not already present:

```gitignore
.env
.env.local
.env*.local
coverage/
.vercel
*.pem
```

---

# ⚠️ Two Things to Verify on Your Side

1. **`STATUS_COLUMN = 'F'`** in `google.repository.ts` — I inferred this from the field order. Open the sheet and confirm which column holds `hasDone`, plus the exact header strings (`Imóvel Rural`, `Observações`), since `row.get()` is case- and accent-sensitive.

2. **`Table.tsx`, `FilterSection.tsx`, `Pagination.tsx`, `CustomModals.tsx`, `Sidebar.tsx`** are full rewrites against the new `SheetContext` / `AuthContext` APIs. I could read their behaviour but not every original Tailwind class, so swap yours back in if the visuals drift.

Want me to also add a hard-delete `/api/v1/auth/account` route using `node-appwrite` (needs a server API key), or a migration checklist for rolling this out without locking out your current users?
