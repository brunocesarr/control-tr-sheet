import { onlyAlphanumeric } from '@/helpers/utils';
import { normaliseDocument } from '@/helpers/validators';

/**
 * Records that appear more than once in the sheet: same CPF/CNPJ AND same CIB
 * (formatting ignored). One property per producer per row is the rule, so a
 * repeat is almost always a copy-paste or an import run twice, and marking
 * one copy as delivered leaves the other pending.
 *
 * The app only points them out (row numbers, what differs); deleting a row
 * stays in the spreadsheet.
 */

export type ComparedField = 'status' | 'name' | 'imovelRural' | 'observations' | 'deliveredAt';

export const COMPARED_FIELDS: readonly ComparedField[] = [
  'status',
  'name',
  'imovelRural',
  'observations',
  'deliveredAt',
];

interface DuplicateRow {
  cellRange: string;
  cpf: string;
  cib?: string;
  name: string;
  hasDone: boolean;
  imovelRural?: string;
  observations?: string;
  deliveredAt?: string;
}

export interface DuplicateGroup<T extends DuplicateRow = DuplicateRow> {
  key: string;
  /** Copies in sheet order (by row number). */
  rows: T[];
  /** Fields whose values are not the same in every copy. */
  differences: ComparedField[];
}

/** Null when the row lacks a document or a CIB: those cannot be compared. */
export function duplicateKey(row: Pick<DuplicateRow, 'cpf' | 'cib'>): string | null {
  const document = normaliseDocument(row.cpf);
  const cib = onlyAlphanumeric(row.cib ?? '').toUpperCase();
  return document && cib ? `${document}|${cib}` : null;
}

export function rowNumber(cellRange: string): number {
  return Number(/\d+$/.exec(cellRange)?.[0] ?? 0);
}

const comparable = (row: DuplicateRow, field: ComparedField): string => {
  if (field === 'status') return row.hasDone ? 'done' : 'pending';
  return (row[field] ?? '').trim().replace(/\s+/g, ' ').toUpperCase();
};

/** Groups with two or more copies, ordered by their first row. */
export function findDuplicateGroups<T extends DuplicateRow>(
  rows: readonly T[]
): DuplicateGroup<T>[] {
  const byKey = new Map<string, T[]>();
  for (const row of rows) {
    const key = duplicateKey(row);
    if (!key) continue;
    const copies = byKey.get(key);
    if (copies) copies.push(row);
    else byKey.set(key, [row]);
  }

  const groups: DuplicateGroup<T>[] = [];
  for (const [key, copies] of byKey) {
    if (copies.length < 2) continue;
    const sorted = [...copies].sort((a, b) => rowNumber(a.cellRange) - rowNumber(b.cellRange));
    const differences = COMPARED_FIELDS.filter(
      (field) => new Set(sorted.map((row) => comparable(row, field))).size > 1
    );
    groups.push({ key, rows: sorted, differences });
  }
  return groups.sort((a, b) => rowNumber(a.rows[0]!.cellRange) - rowNumber(b.rows[0]!.cellRange));
}
