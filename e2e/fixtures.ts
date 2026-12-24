import { test as base, expect, type Page, type Request, type Route } from '@playwright/test';
import { SignJWT } from 'jose';

import { ROW_MISMATCH_MESSAGE } from '../src/helpers/row-identity';
import { E2E_BASE_URL, E2E_JWT_SECRET, E2E_SESSION_COOKIE } from './env';

/**
 * Shared fixtures: a signed-in admin, an in-memory spreadsheet behind
 * /api/v1/sheet*, and a guard that fails the test on any unmocked API call.
 *
 * Everything is intercepted in the browser (page.route), so the server's
 * Google code never runs: the E2E server only renders pages and checks the
 * session cookie.
 */

export interface FakeRow {
  cellRange: string;
  rowKey: string;
  hasDone: boolean;
  status: string;
  cpf: string;
  name: string;
  cib?: string;
  imovelRural?: string;
  observations?: string;
  deliveredAt?: string;
}

/** Must match OWNER_EMAILS in env.ts, so access never depends on the sheet. */
const USER = {
  uid: 'e2e-user',
  name: 'Ana Teste',
  email: 'ana@e2e.test',
};

/** Rows with valid CPFs; two properties share one producer. */
export function seedRows(): FakeRow[] {
  const row = (
    line: number,
    name: string,
    cpf: string,
    hasDone: boolean,
    extra: Partial<FakeRow> = {}
  ): FakeRow => ({
    cellRange: `B${line}`,
    rowKey: line.toString(16).padStart(8, '0'),
    hasDone,
    status: hasDone ? 'ENTREGUE' : 'NÃO ENTREGUE',
    cpf,
    name,
    cib: `${line}.000.000-0`,
    imovelRural: `FAZENDA ${line}`,
    ...extra,
  });
  return [
    row(2, 'ANA PEREIRA', '111.444.777-35', false),
    row(3, 'BRUNO COSTA', '529.982.247-25', true),
    row(4, 'CARLA DIAS', '390.533.447-05', false, { imovelRural: 'FAZENDA BOA VISTA' }),
    row(5, 'CARLA DIAS', '390.533.447-05', false, { imovelRural: 'SITIO SANTA LUZIA' }),
    row(6, 'DANIEL ROCHA', '987.654.321-00', false, { observations: 'Aguardando procuração' }),
  ];
}

export interface Calls {
  status: { cellRange: string; rowKey: string; hasDone: boolean }[];
  bulk: { hasDone: boolean; targets?: { cellRange: string; rowKey: string }[] }[];
  observations: { cellRange: string; rowKey: string; observations: string }[];
  /** Bodies sent to POST /api/v1/sheet (new records). */
  created: Record<string, unknown>[];
  /** Bodies sent to DELETE /api/v1/sheet. */
  deleted: { cellRange: string; rowKey: string }[];
  /** Bodies sent to /api/v1/client-errors. */
  reports: Record<string, unknown>[];
  unexpected: string[];
}

export interface FakeSheet {
  rows: FakeRow[];
  calls: Calls;
  /** Answers the next status write with 409 row-mismatch (moved row). */
  failNextWriteWithMismatch: () => void;
  /** Answers the next status write with a 500 (server failure). */
  failNextWriteWithServerError: () => void;
  /** Set by tests that provoke an error on purpose. */
  allowReports: boolean;
}

export async function mintSession(): Promise<string> {
  return new SignJWT({
    sessionId: 'e2e-session',
    isAdmin: true,
    email: USER.email,
    name: USER.name,
  })
    .setProtectedHeader({ alg: 'HS256', typ: 'JWT' })
    .setSubject(USER.uid)
    .setIssuer('control-tr-sheet')
    .setAudience('control-tr-sheet:web')
    .setIssuedAt()
    .setExpirationTime('2h')
    .sign(new TextEncoder().encode(E2E_JWT_SECRET));
}

const json = (route: Route, body: unknown, status = 200) =>
  route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(body) });

async function installFakes(page: Page, sheet: FakeSheet): Promise<void> {
  let mismatchNext = false;
  let serverErrorNext = false;
  sheet.failNextWriteWithMismatch = () => {
    mismatchNext = true;
  };
  sheet.failNextWriteWithServerError = () => {
    serverErrorNext = true;
  };

  // Registered first = matched last: anything below that is not mocked.
  await page.route('**/api/v1/**', (route) => {
    sheet.calls.unexpected.push(`${route.request().method()} ${route.request().url()}`);
    return route.abort();
  });

  // Session: reading the cookie is the real server route (it verifies the JWT,
  // and the user is an owner, so no sheet is read). Creating or deleting it
  // would need Firebase: faked. With a cookie that has time left, the page
  // never loads Firebase at all.
  await page.route('**/api/v1/auth/session', (route) => {
    const method = route.request().method();
    if (method === 'GET') return route.continue();
    if (method === 'DELETE') {
      // Like the real route: the cookie is cleared on sign-out.
      return route.fulfill({
        status: 200,
        contentType: 'application/json',
        headers: { 'set-cookie': `${E2E_SESSION_COOKIE}=; Path=/; Max-Age=0; HttpOnly` },
        body: JSON.stringify({ ok: true }),
      });
    }
    return json(route, { ok: true });
  });

  // Firebase Auth must never be reached from a test.
  await page.route(/(identitytoolkit|securetoken)\.googleapis\.com/, (route) => {
    sheet.calls.unexpected.push(`${route.request().method()} ${route.request().url()}`);
    return route.abort();
  });

  await page.route('**/api/v1/sheet', async (route, request) => {
    if (request.method() === 'GET') return json(route, sheet.rows);
    if (request.method() === 'POST') {
      // Mirrors the route: same CPF/CNPJ + CIB is refused, otherwise the row
      // lands after the last one.
      const body = parseBody(request) as Record<string, string | boolean>;
      sheet.calls.created.push(body);
      const digits = (value: unknown) => String(value ?? '').replace(/[^0-9A-Z]/gi, '');
      const existing = sheet.rows.find(
        (r) => digits(r.cpf) === digits(body.cpf) && digits(r.cib) === digits(body.cib)
      );
      if (existing) {
        return json(
          route,
          {
            message: `Já existe um registro com este CPF/CNPJ e CIB (linha ${existing.cellRange.slice(1)} da planilha).`,
            code: 'duplicate',
          },
          409
        );
      }
      const line = Math.max(...sheet.rows.map((r) => Number(r.cellRange.slice(1)))) + 1;
      const created: FakeRow = {
        cellRange: `B${line}`,
        rowKey: line.toString(16).padStart(8, '0'),
        ...statusOf(body.hasDone === true),
        cpf: String(body.cpf),
        name: String(body.name).toUpperCase(),
        cib: body.cib ? String(body.cib) : undefined,
        imovelRural: body.imovelRural ? String(body.imovelRural).toUpperCase() : undefined,
        observations: body.observations ? String(body.observations) : undefined,
      };
      sheet.rows.push(created);
      return json(route, created, 201);
    }
    if (request.method() === 'DELETE') {
      const body = parseBody(request) as Calls['deleted'][number];
      sheet.calls.deleted.push(body);
      const index = sheet.rows.findIndex(
        (r) => r.cellRange === body.cellRange && r.rowKey === body.rowKey
      );
      if (index < 0) {
        return json(route, { message: ROW_MISMATCH_MESSAGE, code: 'row-mismatch' }, 409);
      }
      // Rows below move up, like in Google Sheets.
      sheet.rows.splice(index, 1);
      sheet.rows.forEach((r, i) => {
        if (i >= index) r.cellRange = `B${Number(r.cellRange.slice(1)) - 1}`;
      });
      return json(route, { cellRange: body.cellRange, deleted: true });
    }
    if (request.method() !== 'PATCH') return route.abort();

    const body = parseBody(request) as Calls['status'][number];
    sheet.calls.status.push(body);
    if (serverErrorNext) {
      serverErrorNext = false;
      return json(route, { message: 'Não foi possível atualizar o status.' }, 500);
    }
    if (mismatchNext) {
      mismatchNext = false;
      return json(route, { message: ROW_MISMATCH_MESSAGE, code: 'row-mismatch' }, 409);
    }
    const row = sheet.rows.find((r) => r.cellRange === body.cellRange);
    if (row) Object.assign(row, statusOf(body.hasDone));
    return json(route, { cellRange: body.cellRange, hasDone: body.hasDone });
  });

  await page.route('**/api/v1/sheet/update-all-status', (route, request) => {
    const body = parseBody(request) as Calls['bulk'][number];
    sheet.calls.bulk.push(body);
    const targets = body.targets ?? sheet.rows;
    let updated = 0;
    for (const target of targets) {
      const row = sheet.rows.find((r) => r.cellRange === target.cellRange);
      if (row && row.hasDone !== body.hasDone) {
        Object.assign(row, statusOf(body.hasDone));
        updated += 1;
      }
    }
    return json(route, {
      updated,
      skipped: targets.length - updated,
      changed: targets.map(({ cellRange, rowKey }) => ({ cellRange, rowKey })),
    });
  });

  await page.route('**/api/v1/sheet/observations', (route, request) => {
    const body = parseBody(request) as Calls['observations'][number];
    sheet.calls.observations.push(body);
    const row = sheet.rows.find((r) => r.cellRange === body.cellRange);
    const observations = body.observations.trim();
    if (row) row.observations = observations || undefined;
    return json(route, {
      statusCellRange: body.cellRange,
      observationsCellRange: body.cellRange.replace(/^[A-Z]+/, 'G'),
      observations,
    });
  });

  // Error reports: recorded, so a test can assert what would be logged.
  await page.route('**/api/v1/client-errors', (route, request) => {
    sheet.calls.reports.push(parseBody(request) as Record<string, unknown>);
    return route.fulfill({ status: 204 });
  });

  await page.route('**/api/v1/history**', (route) =>
    json(route, [
      {
        at: '2026-12-22 09:30:00',
        user: 'Ana Teste',
        email: USER.email,
        action: 'Status',
        row: 3,
        cpf: '529.982.247-25',
        name: 'BRUNO COSTA',
        cib: '3.000.000-0',
        before: 'NÃO ENTREGUE',
        after: 'ENTREGUE',
        rowKey: '00000003',
      },
    ])
  );
}

const statusOf = (hasDone: boolean) => ({
  hasDone,
  status: hasDone ? 'ENTREGUE' : 'NÃO ENTREGUE',
});

const parseBody = (request: Request): unknown => JSON.parse(request.postData() ?? 'null');

export const test = base.extend<{ sheet: FakeSheet }>({
  sheet: async ({ page, context }, use) => {
    const sheet: FakeSheet = {
      rows: seedRows(),
      calls: {
        status: [],
        bulk: [],
        observations: [],
        created: [],
        deleted: [],
        reports: [],
        unexpected: [],
      },
      failNextWriteWithMismatch: () => {},
      failNextWriteWithServerError: () => {},
      allowReports: false,
    };
    await context.addCookies([
      { name: E2E_SESSION_COOKIE, value: await mintSession(), url: E2E_BASE_URL, httpOnly: true },
    ]);
    await installFakes(page, sheet);

    await use(sheet);

    expect(sheet.calls.unexpected, 'API calls without a mock').toEqual([]);
    // Every test doubles as a check that the page raised no error report.
    if (!sheet.allowReports) {
      expect(sheet.calls.reports, 'error reports raised by the page').toEqual([]);
    }
  },
});

export { expect };

/** The record as rendered: a card on phones and tablets, a table row on desktop. */
export function record(page: Page, name: string, nth = 0) {
  return page.locator('article, tbody tr').filter({ hasText: name }).nth(nth);
}
