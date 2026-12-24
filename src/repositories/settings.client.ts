import { apiManagerSheet } from '@/repositories/base/apiControlSheet';

export interface SeasonSettingsResponse {
  /** Deadline set on screen; null means NEXT_PUBLIC_SEASON_DEADLINE applies. */
  override: string | null;
  /** False when the server has no Firestore: the deadline cannot be edited. */
  editable: boolean;
  updatedAt: string | null;
  updatedBy: string | null;
}

function normalise(
  data: Partial<SeasonSettingsResponse> | null | undefined
): SeasonSettingsResponse {
  return {
    override: typeof data?.override === 'string' && data.override ? data.override : null,
    editable: data?.editable === true,
    updatedAt: typeof data?.updatedAt === 'string' ? data.updatedAt : null,
    updatedBy: typeof data?.updatedBy === 'string' ? data.updatedBy : null,
  };
}

export async function fetchSeasonSettings(): Promise<SeasonSettingsResponse> {
  const { data } =
    await apiManagerSheet.get<Partial<SeasonSettingsResponse>>('/api/v1/settings/season');
  return normalise(data);
}

/** `null` removes the on-screen deadline (back to the server default). */
export async function saveSeasonDeadline(deadline: string | null): Promise<SeasonSettingsResponse> {
  const { data } = await apiManagerSheet.put<Partial<SeasonSettingsResponse>>(
    '/api/v1/settings/season',
    { deadline }
  );
  return normalise(data);
}
