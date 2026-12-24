/** What kind of change a history entry records. */
export type HistoryAction =
  | 'Status'
  | 'Status em lote'
  | 'Zerar temporada'
  | 'Observação'
  | 'Inclusão'
  | 'Exclusão'
  | 'Edição';

/**
 * One line of the "Histórico" tab: who changed which record, when, and from
 * what to what. Written by the API after every successful write.
 */
export interface HistoryEntry {
  /** São Paulo local time, 'YYYY-MM-DD HH:mm:ss' (sorts as text). */
  at: string;
  user: string;
  email: string;
  action: HistoryAction;
  /** Sheet row number at the time of the change; null for whole-sheet actions. */
  row: number | null;
  cpf: string;
  name: string;
  cib: string;
  before: string;
  after: string;
  /** Record identity (helpers/row-identity.ts), to filter one record's history. */
  rowKey: string;
}
