import type { SeasonNow } from '@/helpers/season-compare';
import { apiManagerSheet } from '@/repositories/base/apiControlSheet';

/** A closed season, as GET /api/v1/archive/seasons lists it (newest first). */
export interface SeasonSummary {
  id: string;
  label: string;
  createdAt: string;
  createdBy: string;
  total: number;
  done: number;
  pending: number;
  resetDone?: boolean;
}

/** One record of a closed season, compared with the sheet when it was fetched. */
export interface SeasonRecord {
  row: number;
  rowKey: string;
  hasDone: boolean;
  cpf: string;
  name: string;
  cib: string;
  imovelRural: string;
  observations: string;
  now: SeasonNow;
}

/** Admin only on the server. */
export async function fetchSeasons(): Promise<SeasonSummary[]> {
  const { data } = await apiManagerSheet.get<SeasonSummary[]>('/api/v1/archive/seasons');
  return Array.isArray(data) ? data : [];
}

/** Admin only on the server. The whole season: around one entry per sheet row. */
export async function fetchSeasonRecords(
  id: string
): Promise<{ summary: SeasonSummary | null; records: SeasonRecord[] }> {
  const { data } = await apiManagerSheet.get<{
    summary?: SeasonSummary;
    records?: SeasonRecord[];
  }>(`/api/v1/archive/seasons/${encodeURIComponent(id)}`);
  return {
    summary: data?.summary ?? null,
    records: Array.isArray(data?.records) ? data.records : [],
  };
}
