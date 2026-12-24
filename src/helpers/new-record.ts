import { MAX_OBSERVATION_LENGTH } from '@/helpers/sheet-observations';
import { formatDocument } from '@/helpers/utils';
import { detectDocumentType, normaliseDocument, validateDocument } from '@/helpers/validators';

/**
 * A record typed in the "Novo registro" form, shared by the form and the API
 * so both apply the same rules.
 *
 * The spreadsheet's conventions (checked against the real sheet): names and
 * properties in capitals, CPF as 000.000.000-00, CIB as 0.000.000-0. New
 * rows follow them so they sort, filter and match like the old ones.
 */
export interface NewRecordInput {
  cpf: string;
  name: string;
  cib: string;
  imovelRural: string;
  observations: string;
  hasDone: boolean;
}

export type NewRecordField = Exclude<keyof NewRecordInput, 'hasDone'>;
export type NewRecordErrors = Partial<Record<NewRecordField, string>>;

export const NEW_RECORD_LIMITS = { name: 120, cib: 30, imovelRural: 120 } as const;

const collapse = (value: unknown) =>
  typeof value === 'string' ? value.replace(/\s+/g, ' ').trim() : '';

/** 8 digits → 0.000.000-0, the sheet's format. Anything else stays as typed, in capitals. */
export function formatCib(value: string): string {
  const compact = value.toUpperCase().replace(/\s+/g, '');
  const digits = compact.replace(/\D/g, '');
  if (digits.length === 8 && digits === compact.replace(/[.\-]/g, '')) {
    return digits.replace(/^(\d)(\d{3})(\d{3})(\d)$/, '$1.$2.$3-$4');
  }
  return compact;
}

/** Trims, applies the sheet's casing and formats. Accepts untrusted input. */
export function normaliseNewRecord(raw: unknown): NewRecordInput {
  const body = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
  const cpf = collapse(body.cpf);
  return {
    cpf: cpf ? formatDocument(cpf) : '',
    name: collapse(body.name).toUpperCase(),
    cib: formatCib(collapse(body.cib)),
    imovelRural: collapse(body.imovelRural).toUpperCase(),
    observations:
      typeof body.observations === 'string' ? body.observations.replace(/\r\n/g, '\n').trim() : '',
    hasDone: body.hasDone === true,
  };
}

/**
 * Google Sheets turns a cell value starting with "=" into a formula, which
 * could fetch outside data or show something other than what was typed.
 */
export function startsLikeFormula(value: string): boolean {
  return value.trimStart().startsWith('=');
}

/** Field → message, empty when valid. Expects normaliseNewRecord's output. */
export function validateNewRecord(input: NewRecordInput): NewRecordErrors {
  const errors: NewRecordErrors = {};

  if (!input.name) errors.name = 'Informe o nome do contribuinte.';
  else if (input.name.length < 3) errors.name = 'O nome precisa de pelo menos 3 letras.';
  else if (input.name.length > NEW_RECORD_LIMITS.name)
    errors.name = `Use até ${NEW_RECORD_LIMITS.name} caracteres.`;

  const document = normaliseDocument(input.cpf);
  if (!document) errors.cpf = 'Informe o CPF ou CNPJ.';
  else if (detectDocumentType(document) === 'unknown' || !validateDocument(document))
    errors.cpf = 'CPF ou CNPJ inválido. Confira os números.';

  if (input.cib.length > NEW_RECORD_LIMITS.cib)
    errors.cib = `Use até ${NEW_RECORD_LIMITS.cib} caracteres.`;
  else if (input.cib && !/^[0-9A-Z.\-/]+$/.test(input.cib))
    errors.cib = 'Use só letras, números, ponto e hífen.';

  if (input.imovelRural.length > NEW_RECORD_LIMITS.imovelRural)
    errors.imovelRural = `Use até ${NEW_RECORD_LIMITS.imovelRural} caracteres.`;

  if (input.observations.length > MAX_OBSERVATION_LENGTH)
    errors.observations = `Use até ${MAX_OBSERVATION_LENGTH} caracteres.`;

  for (const field of ['name', 'imovelRural', 'observations'] as const) {
    if (!errors[field] && startsLikeFormula(input[field])) {
      errors[field] = 'Não pode começar com "=".';
    }
  }

  return errors;
}
