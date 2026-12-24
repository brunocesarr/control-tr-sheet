import type { RawSheetRow } from '@/interfaces/tr-sheet';
import { apiManagerSheet } from '@/repositories/base/apiControlSheet';

export interface TrashListItem {
  id: string;
  deletedAt: string;
  deletedBy: string;
  row: number | null;
  cpf: string;
  name: string;
  cib: string;
  imovelRural: string;
  observations: string;
  hasDone: boolean;
}

export interface TrashResponse {
  /** False when the server has no Firestore: deletions are not kept. */
  enabled: boolean;
  retentionDays: number;
  items: TrashListItem[];
}

export async function fetchTrash(): Promise<TrashResponse> {
  const { data } = await apiManagerSheet.get<Partial<TrashResponse>>('/api/v1/trash');
  return {
    enabled: data?.enabled !== false,
    retentionDays: typeof data?.retentionDays === 'number' ? data.retentionDays : 30,
    items: Array.isArray(data?.items) ? data.items : [],
  };
}

/** Puts the record back at the end of the sheet. */
export async function restoreFromTrash(id: string): Promise<RawSheetRow> {
  const { data } = await apiManagerSheet.post<RawSheetRow>('/api/v1/trash', { id });
  return data;
}
