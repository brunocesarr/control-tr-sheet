import { apiManagerSheet } from '@/repositories/base/apiControlSheet';

export interface SheetRevision {
  /** False when the server has no Redis backend: stop polling. */
  enabled: boolean;
  /** Null for one round when the server could not read it. */
  revision: number | null;
}

/** GET /api/v1/sheet/revision — cheap freshness check for the ITR list. */
export async function readSheetRevision(): Promise<SheetRevision> {
  const { data } = await apiManagerSheet.get<Partial<SheetRevision>>('/api/v1/sheet/revision');
  return {
    enabled: data?.enabled !== false,
    revision: typeof data?.revision === 'number' ? data.revision : null,
  };
}
