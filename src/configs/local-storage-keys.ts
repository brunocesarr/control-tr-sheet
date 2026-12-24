import { clientEnv } from '@/configs/env.client';

/**
 * Cache / cookie key names, suffixed per environment so that a local dev
 * session can never be mistaken for a production one in the same browser.
 */
const suffix = clientEnv.environmentSuffix ? `_${clientEnv.environmentSuffix}` : '';

export class LocalStorageKeysCache {
  /** httpOnly session cookie set by POST /api/v1/auth/session. */
  static readonly AUTHENTICATION_SESSION_USER_TR_SHEET: string = `user_session${suffix}`;

  /**
   * @deprecated No longer written. The cached sheet payload held CPF/CNPJ and
   * names, which must not persist on the device. Kept only so
   * localStorage.service can purge it from browsers that still have it.
   */
  static readonly CACHE_SHEET_TR_DATA: string = `sheet_tr_data${suffix}`;

  /** Persisted table filter preferences (page size). */
  static readonly SHEET_FILTER_PREFERENCES: string = `sheet_filter${suffix}`;

  /** Grouping of the deliveries chart: 'day' | 'week' | 'month'. */
  static readonly DELIVERIES_GRAIN: string = `deliveries_grain${suffix}`;
}

/**
 * Session cookie name, shared by proxy.ts (Node runtime in Next 16) and the
 * route handlers. Derived from the class above so the two can never drift.
 */
export const SESSION_COOKIE_NAME = LocalStorageKeysCache.AUTHENTICATION_SESSION_USER_TR_SHEET;
