/**
 * Row identity, used to refuse writes that would land on the wrong person.
 *
 * Writes address a row by its A1 position (e.g. 'B123'), which the client got
 * from its last read. If someone inserts, deletes or sorts rows directly in
 * Google Sheets in the meantime, that position now holds another record, and
 * a toggle would silently mark the wrong producer as delivered.
 *
 * The server attaches `rowKey` to every row it reads; every write sends it
 * back, and the server re-reads the target row and compares before writing.
 *
 * What makes the key:
 * - CPF/CNPJ + CIB identify a property (the same producer appears once per
 *   property, so CPF alone is not unique).
 * - The name is used only when both are empty, so fixing a typo in a name
 *   does not make every pending write on that row fail.
 *
 * Pure and dependency-free: it runs on the server (to issue and check keys)
 * and is unit-tested without the Sheets API.
 */

export interface RowIdentityFields {
  cpf?: string | null;
  cib?: string | null;
  name?: string | null;
}

/** Same comparison rules the sheet's humans apply: case, accents, punctuation and spacing do not matter. */
function normalise(value: string | null | undefined): string {
  return (value ?? '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, '');
}

/** 32-bit FNV-1a, hex. Not a security primitive: only a compact equality check. */
function fnv1a(input: string): string {
  let hash = 0x811c9dc5;
  for (let index = 0; index < input.length; index += 1) {
    hash ^= input.charCodeAt(index);
    hash = Math.imul(hash, 0x01000193);
  }
  return (hash >>> 0).toString(16).padStart(8, '0');
}

export function rowIdentityKey({ cpf, cib, name }: RowIdentityFields): string {
  const document = normalise(cpf);
  const property = normalise(cib);
  const basis = document || property ? `d:${document}|c:${property}` : `n:${normalise(name)}`;
  return fnv1a(basis);
}

/** Accepts only what rowIdentityKey produces, so the API can validate input. */
export const ROW_KEY_PATTERN = /^[0-9a-f]{8}$/;

/**
 * Thrown by the repository when the target row no longer matches. Route
 * handlers map it to HTTP 409, and the client reloads.
 */
export class RowMismatchError extends Error {
  constructor(cellRange: string) {
    super(
      `A linha ${cellRange.replace(/^[A-Z]+/, '')} da planilha mudou desde o último carregamento.`
    );
    this.name = 'RowMismatchError';
  }
}

/** User-facing text for a 409, shared by every write route. */
export const ROW_MISMATCH_MESSAGE =
  'A planilha foi alterada por outra pessoa enquanto você trabalhava. Os dados foram recarregados: confira o registro e tente de novo.';
