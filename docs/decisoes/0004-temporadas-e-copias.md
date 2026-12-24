# 0004 — Temporadas fechadas e cópias diárias no Firestore

**Status:** aceita · dezembro de 2026

## Contexto

"Zerar temporada" marcava todos os registros como não entregues e a
situação do ano anterior se perdia. A planilha também pode ser alterada por
qualquer pessoa com acesso a ela (linhas apagadas ou reordenadas), sem
nenhuma cópia para voltar.

## Decisão

- **Fechar temporada** substitui "Zerar temporada". Antes de mudar qualquer
  status, o app guarda todas as colunas de todas as linhas em
  `seasons/{data-nome}` no Firestore. Só depois de a cópia estar gravada os
  status são zerados. Confirmação digitando FECHAR.
- **Cópia diária**: a primeira leitura da planilha de cada dia (horário de
  Brasília) guarda uma cópia em `backups/{AAAA-MM-DD}` depois de responder,
  via `after()`. Ficam 30 dias. Há também "Fazer cópia agora".
- Cada cópia guarda o resumo no documento principal e as linhas em
  `…/chunks/{n}` (500 linhas por documento, como JSON), longe do limite de
  1 MiB por documento.
- A página **Temporadas e cópias** (`/arquivo`, só admin) compara cada cópia
  com a planilha atual, baixa o CSV completo e restaura registros excluídos
  desde então (no fim da planilha, sem duplicar).

## Por que não um agendador (Vercel Schedules / Cron)

Daria uma cópia até em dias sem uso, mas exige configuração e verificação
na Vercel (função privada com gatilho, ou rota pública com segredo). Com até
10 pessoas usando o painel quase todo dia útil, a cópia no primeiro acesso
cobre o caso sem infraestrutura nova. Se fizer falta, a rota
`POST /api/v1/archive/backups` já faz a cópia e pode ser ligada a um
agendamento depois.

## Consequências

- Um dia sem nenhum acesso ao painel não tem cópia própria (a anterior
  continua valendo).
- Custo: cerca de 6 documentos por cópia; bem dentro do plano gratuito.
- As regras do Firestore já negam todo acesso pelo navegador, inclusive às
  coleções novas; só o servidor lê e grava.
