import { normaliseDocument } from '@/helpers/validators';

/**
 * One producer (CPF/CNPJ) across all of their properties.
 *
 * The sheet has one row per property (CIB), so the same person appears once
 * per farm: 2,093 rows are fewer producers. Grouping lets the team see
 * "3 imóveis, 2 entregues" and act on a producer as a whole.
 */
export interface ProducerSummary {
  /** normaliseDocument(cpf): formatting-insensitive. */
  key: string;
  name: string;
  cpf: string;
  total: number;
  done: number;
  /** STATUS cells of every property, in sheet order. */
  cellRanges: string[];
}

interface ProducerRow {
  cpf: string;
  name: string;
  hasDone: boolean;
  cellRange: string;
}

/** Rows without a document cannot be grouped (no reliable identity). */
export function producerKey(cpf: string | null | undefined): string | null {
  const key = normaliseDocument(cpf);
  return key.length > 0 ? key : null;
}

export function buildProducerIndex(rows: readonly ProducerRow[]): Map<string, ProducerSummary> {
  const index = new Map<string, ProducerSummary>();
  for (const row of rows) {
    const key = producerKey(row.cpf);
    if (!key) continue;

    const summary = index.get(key);
    if (summary) {
      summary.total += 1;
      if (row.hasDone) summary.done += 1;
      summary.cellRanges.push(row.cellRange);
      // Names drift between rows ("ADAO NUNES" / "ADAO NUNES DE ALMEIDA"):
      // keep the most complete spelling.
      if (row.name.length > summary.name.length) summary.name = row.name;
    } else {
      index.set(key, {
        key,
        name: row.name,
        cpf: row.cpf,
        total: 1,
        done: row.hasDone ? 1 : 0,
        cellRanges: [row.cellRange],
      });
    }
  }
  return index;
}

/**
 * The producer a search is pinned to: the keyword IS one producer's document
 * (as set by focusProducer), and that producer has more than one property.
 */
export function findFocusedProducer(
  index: ReadonlyMap<string, ProducerSummary>,
  keyword: string
): ProducerSummary | null {
  const key = producerKey(keyword);
  // 11 = shortest valid document (CPF); a partial number is a search, not a focus.
  if (!key || key.length < 11) return null;
  const summary = index.get(key);
  return summary && summary.total > 1 ? summary : null;
}
