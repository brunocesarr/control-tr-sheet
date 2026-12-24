import { producerSlug } from '@/helpers/producer-slug';
import { producerKey } from '@/helpers/producers';

/**
 * Compares a closed season with the sheet now: who delivered then and has
 * not delivered yet this season is who to call first.
 *
 * Pure. The current state comes either from each record's `now` (as the
 * archive API computed it) or, fresher, from the rows already loaded in the
 * browser (`current`: rowKey → hasDone).
 */

export type SeasonNow = 'done' | 'pending' | 'missing';

export interface SeasonRecordLike {
  rowKey: string;
  /** Status in the closed season. */
  hasDone: boolean;
  cpf: string;
  name: string;
  now: SeasonNow;
}

export interface SeasonComparison<T extends SeasonRecordLike> {
  /** Records in the closed season. */
  total: number;
  /** Delivered in the closed season. */
  deliveredThen: number;
  /** Delivered then and already delivered again. */
  deliveredAgain: number;
  /** Delivered then, pending now. */
  deliveredThenPendingNow: T[];
  /** Pending then, delivered now. */
  recovered: number;
  /** In the closed season, no longer in the sheet. */
  missingNow: T[];
}

export interface ProducerFollowUp {
  key: string;
  slug: string;
  name: string;
  cpf: string;
  /** How many of the producer's properties are in the list. */
  properties: number;
}

function nowFrom(current: ReadonlyMap<string, boolean>, rowKey: string): SeasonNow {
  if (!current.has(rowKey)) return 'missing';
  return current.get(rowKey) ? 'done' : 'pending';
}

export function compareSeason<T extends SeasonRecordLike>(
  records: readonly T[],
  current?: ReadonlyMap<string, boolean>
): SeasonComparison<T> {
  const result: SeasonComparison<T> = {
    total: records.length,
    deliveredThen: 0,
    deliveredAgain: 0,
    deliveredThenPendingNow: [],
    recovered: 0,
    missingNow: [],
  };

  for (const record of records) {
    const now = current ? nowFrom(current, record.rowKey) : record.now;
    if (now === 'missing') result.missingNow.push(record);

    if (record.hasDone) {
      result.deliveredThen += 1;
      if (now === 'done') result.deliveredAgain += 1;
      else if (now === 'pending') result.deliveredThenPendingNow.push(record);
    } else if (now === 'done') {
      result.recovered += 1;
    }
  }
  return result;
}

/** One entry per producer, by name. Records without a document are left out. */
export function groupByProducer(records: readonly SeasonRecordLike[]): ProducerFollowUp[] {
  const byKey = new Map<string, ProducerFollowUp>();
  for (const record of records) {
    const key = producerKey(record.cpf);
    const slug = producerSlug(record.cpf);
    if (!key || !slug) continue;

    const entry = byKey.get(key);
    if (entry) {
      entry.properties += 1;
      if (record.name.length > entry.name.length) entry.name = record.name;
    } else {
      byKey.set(key, { key, slug, name: record.name, cpf: record.cpf, properties: 1 });
    }
  }
  return [...byKey.values()].sort((a, b) => a.name.localeCompare(b.name, 'pt-BR'));
}
