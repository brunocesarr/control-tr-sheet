import { producerKey } from '@/helpers/producers';

/**
 * Short, URL-safe identifier of a producer for /produtores/{slug}.
 *
 * A hash of the normalised CPF/CNPJ (32-bit FNV-1a, 8 hex characters), so
 * the document itself never lands in an address bar, browser history or
 * request logs. It is NOT a secret: a CPF has few enough combinations to be
 * guessed from it. Collisions are possible in theory; the producer page
 * shows every producer that shares a slug.
 */
export const PRODUCER_SLUG_PATTERN = /^[0-9a-f]{8}$/;

function fnv1a(text: string): string {
  let hash = 0x811c9dc5;
  for (let index = 0; index < text.length; index += 1) {
    hash ^= text.charCodeAt(index);
    hash = Math.imul(hash, 0x01000193) >>> 0;
  }
  return hash.toString(16).padStart(8, '0');
}

/** Null for rows without a document: they cannot be grouped. */
export function producerSlug(cpf: string | null | undefined): string | null {
  const key = producerKey(cpf);
  return key ? fnv1a(`producer|${key}`) : null;
}
