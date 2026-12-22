# 0001 · Dependência do plano gratuito do Appwrite

- **Status:** proposta, aguardando decisão
- **Data:** 22/12/2026

## Contexto

O login (e-mail e senha, cadastro, recuperação de senha, perfil) e o papel de
administrador (label `admin`) vêm do Appwrite Cloud, no plano **Free**. O resto
do app já não depende dele: depois do login, a sessão é um cookie próprio
(JWT assinado pelo servidor) e os dados ficam na planilha do Google.

A política do plano Free mudou em 2026:

- Projeto sem **atividade de desenvolvimento por 7 dias seguidos** é **pausado**.
  Pausado, ninguém consegue entrar no app. Reativa-se pelo Console do Appwrite.
- Projeto que fica **pausado por 90 dias é apagado**, com todos os usuários.
- Planos pagos nunca são pausados nem apagados por inatividade.

O job `keep-alive.yml` faz uma chamada autenticada a cada poucos dias, mas a
regra fala em atividade de _desenvolvimento_: **não há garantia de que o job
conte**. Na entressafra (meses sem uso), o risco real é o projeto ser pausado
e, se ninguém perceber, apagado.

Onde o Appwrite é usado: `src/configs/appwrite.ts`,
`src/contexts/useAuthContext.tsx` (login, cadastro, recuperação, perfil),
`src/app/api/v1/auth/session/route.ts` (troca do JWT do Appwrite pelo cookie
do app), `src/components/profile/ProfileHeader.tsx` e o job de keep-alive.

## Opções

|     | Opção                                                                                                    | Custo                | Esforço             | Risco que sobra                                  |
| --- | -------------------------------------------------------------------------------------------------------- | -------------------- | ------------------- | ------------------------------------------------ |
| A   | Manter o Free + job + abrir o Console 1×/semana                                                          | R$ 0                 | nenhum              | Depende de alguém lembrar; pausa derruba o login |
| B   | Plano pago do Appwrite (Pro US$ 25/mês; há um "Start" a partir de US$ 10/mês, confirmar se ainda existe) | US$ 10–25/mês        | nenhum (só o plano) | Nenhum de pausa; continua um serviço a mais      |
| C   | **Entrar com Google** (Auth.js) + lista de e-mails autorizados                                           | R$ 0                 | ~1–2 dias           | Exige conta Google para cada usuário             |
| D   | Outro provedor de login (ex.: Clerk, pelo Marketplace da Vercel)                                         | grátis até certo uso | ~1–2 dias           | Troca um fornecedor por outro                    |

**Opção C em detalhe.** A equipe já trabalha no Google (a planilha). O login
vira um botão "Entrar com Google". Quem pode entrar, e quem é admin, fica numa
variável de ambiente ou numa aba "Usuários" da própria planilha. O cookie de
sessão, o `proxy.ts` e as regras de admin continuam iguais, porque já são do
app. Saem: Appwrite, as telas de cadastro e de recuperação de senha (o Google
cuida disso) e o job de keep-alive. Precisa de um cliente OAuth no Google
Cloud (gratuito) e de migrar quem hoje entra com senha (avisar a equipe).

## Recomendação

1. **Agora, antes da entressafra:** opção B se o app não pode ficar fora do ar
   na temporada; senão, opção A com um lembrete semanal fixo.
2. **Definitivo:** opção C. Remove o serviço extra, o custo e o risco de
   pausa/exclusão, e simplifica o login para quem já usa Google.

## Decisão

_A preencher._

## Fontes

- [Changelog do Appwrite: pausa de projetos Free por inatividade (fev/2026)](https://appwrite.io/changelog/entry/2026-02-20-1)
- [Plano Free do Appwrite](https://appwrite.io/docs/advanced/platform/free)
- [Preços do Appwrite Cloud](https://appwrite.io/pricing)
