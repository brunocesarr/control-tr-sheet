import { normaliseNewRecord, validateNewRecord, type NewRecordInput } from '@/helpers/new-record';
import { rowIdentityKey } from '@/helpers/row-identity';
import { COLUMN_ALIASES, HeaderResolver } from '@/helpers/sheet-headers';
import { parseStatus } from '@/helpers/sheet-status';

/**
 * "Importar registros": text pasted from Excel / Google Sheets, or a CSV
 * file, turned into records checked with the same rules as the form.
 *
 * Pure (no DOM, no network), so the whole preview is unit-tested.
 */

/** Most records one import sends; the API enforces the same limit. */
export const MAX_IMPORT_RECORDS = 500;

const FIELDS = ['cpf', 'name', 'cib', 'imovelRural', 'observations', 'status'] as const;
type ImportField = (typeof FIELDS)[number];

/** Column order assumed when the first line is not a header row. */
export const IMPORT_TEMPLATE_HEADERS = [
  'CPF/CNPJ',
  'NOME',
  'CIB',
  'IMÓVEL RURAL',
  'OBSERVAÇÕES',
  'STATUS',
] as const;

const ALIASES: Record<ImportField, readonly string[]> = {
  cpf: COLUMN_ALIASES.cpf,
  name: COLUMN_ALIASES.name,
  cib: COLUMN_ALIASES.cib,
  imovelRural: COLUMN_ALIASES.imovelRural,
  observations: COLUMN_ALIASES.observations,
  status: COLUMN_ALIASES.status,
};

/** Tab when pasted from a spreadsheet; otherwise whichever of ; or , is more common. */
export function detectDelimiter(text: string): string {
  const firstLine = text.split(/\r?\n/, 1)[0] ?? '';
  if (firstLine.includes('\t')) return '\t';
  const semicolons = firstLine.split(';').length;
  const commas = firstLine.split(',').length;
  return semicolons >= commas ? ';' : ',';
}

/** RFC 4180-style parsing: quoted fields, "" escapes, line breaks inside quotes. */
export function parseDelimited(text: string, delimiter = detectDelimiter(text)): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let field = '';
  let quoted = false;
  const source = text.replace(/^\uFEFF/, '');

  for (let index = 0; index < source.length; index += 1) {
    const char = source[index];
    if (quoted) {
      if (char === '"') {
        if (source[index + 1] === '"') {
          field += '"';
          index += 1;
        } else {
          quoted = false;
        }
      } else {
        field += char;
      }
      continue;
    }
    if (char === '"' && field === '') quoted = true;
    else if (char === delimiter) {
      row.push(field);
      field = '';
    } else if (char === '\n' || char === '\r') {
      if (char === '\r' && source[index + 1] === '\n') index += 1;
      row.push(field);
      rows.push(row);
      row = [];
      field = '';
    } else field += char;
  }
  if (field !== '' || row.length > 0) {
    row.push(field);
    rows.push(row);
  }
  return rows.filter((cells) => cells.some((cell) => cell.trim() !== ''));
}

/** Which column holds which field; `hasHeader` when the first row named them. */
export function detectColumns(firstRow: readonly string[]): {
  columns: Partial<Record<ImportField, number>>;
  hasHeader: boolean;
} {
  const headers = new HeaderResolver(firstRow);
  const columns: Partial<Record<ImportField, number>> = {};
  for (const field of FIELDS) {
    const match = headers.find(ALIASES[field]);
    if (match) columns[field] = match.index;
  }
  // A header row must at least name the two required columns.
  if (columns.cpf !== undefined && columns.name !== undefined) {
    return { columns, hasHeader: true };
  }
  return {
    columns: Object.fromEntries(FIELDS.map((field, index) => [field, index])),
    hasHeader: false,
  };
}

export type ImportProblem =
  | { kind: 'invalid'; message: string }
  | { kind: 'exists'; row: number }
  | { kind: 'repeated'; line: number };

export interface ImportRow {
  /** Line in the pasted text / file, counting the header, from 1. */
  line: number;
  input: NewRecordInput;
  problem: ImportProblem | null;
}

export interface ImportPreview {
  rows: ImportRow[];
  hasHeader: boolean;
  ready: number;
  /** More lines than MAX_IMPORT_RECORDS; the rest were not read. */
  truncated: boolean;
}

/**
 * Parses and checks every line. `existing` maps a record identity (rowKey)
 * to its sheet row, so records already in the sheet are flagged before
 * anything is sent.
 */
export function buildImportPreview(
  text: string,
  existing: ReadonlyMap<string, number>
): ImportPreview {
  const table = parseDelimited(text);
  if (table.length === 0) return { rows: [], hasHeader: false, ready: 0, truncated: false };

  const { columns, hasHeader } = detectColumns(table[0] ?? []);
  const body = hasHeader ? table.slice(1) : table;
  const offset = hasHeader ? 2 : 1;
  const cell = (cells: readonly string[], field: ImportField) => {
    const index = columns[field];
    return index === undefined ? '' : (cells[index] ?? '');
  };

  const seen = new Map<string, number>();
  const rows = body.slice(0, MAX_IMPORT_RECORDS).map((cells, index): ImportRow => {
    const line = index + offset;
    const status = cell(cells, 'status').trim();
    const input = normaliseNewRecord({
      cpf: cell(cells, 'cpf'),
      name: cell(cells, 'name'),
      cib: cell(cells, 'cib'),
      imovelRural: cell(cells, 'imovelRural'),
      observations: cell(cells, 'observations'),
      hasDone: status !== '' && parseStatus(status),
    });

    const errors = Object.values(validateNewRecord(input));
    if (errors.length > 0) {
      return { line, input, problem: { kind: 'invalid', message: errors[0] ?? 'Inválido.' } };
    }
    const key = rowIdentityKey(input);
    const existingRow = existing.get(key);
    if (existingRow !== undefined) {
      return { line, input, problem: { kind: 'exists', row: existingRow } };
    }
    const firstLine = seen.get(key);
    if (firstLine !== undefined) {
      return { line, input, problem: { kind: 'repeated', line: firstLine } };
    }
    seen.set(key, line);
    return { line, input, problem: null };
  });

  return {
    rows,
    hasHeader,
    ready: rows.filter((row) => row.problem === null).length,
    truncated: body.length > MAX_IMPORT_RECORDS,
  };
}

export function describeProblem(problem: ImportProblem): string {
  switch (problem.kind) {
    case 'invalid':
      return problem.message;
    case 'exists':
      return `Já está na planilha (linha ${problem.row}).`;
    case 'repeated':
      return `Repetido: igual à linha ${problem.line} do arquivo.`;
  }
}

/** A starter file with the expected columns and one example row. */
export function importTemplateCsv(): string {
  return `\uFEFF${IMPORT_TEMPLATE_HEADERS.join(';')}\r\n935.411.347-80;FULANO DE TAL;1.234.567-8;FAZENDA EXEMPLO;;NÃO ENTREGUE\r\n`;
}
