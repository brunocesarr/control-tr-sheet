/**
 * Environment for the end-to-end server.
 *
 * Every variable the local .env may hold is set explicitly here: values in
 * process.env take precedence over .env files, so the E2E server never sees
 * real credentials. Google values are placeholders that cannot authenticate,
 * and the browser blocks any API call a test did not mock (fixtures.ts), so
 * no test can reach the real spreadsheet.
 */
export const E2E_PORT = 3200;
export const E2E_BASE_URL = `http://localhost:${E2E_PORT}`;
export const E2E_JWT_SECRET = 'e2e-only-secret-value-at-least-32-characters-long';
const E2E_ENV_SUFFIX = 'e2e';
/** Same rule as src/configs/local-storage-keys.ts: user_session_<suffix>. */
export const E2E_SESSION_COOKIE = `user_session_${E2E_ENV_SUFFIX}`;

export const E2E_SERVER_ENV: Record<string, string> = {
  NEXT_DIST_DIR: '.next-e2e',
  NEXT_TELEMETRY_DISABLED: '1',
  _APP_ENV: 'e2e',

  NEXT_PUBLIC_FIREBASE_API_KEY: 'e2e-placeholder',
  NEXT_PUBLIC_FIREBASE_AUTH_DOMAIN: 'e2e-project.firebaseapp.com',
  NEXT_PUBLIC_FIREBASE_PROJECT_ID: 'e2e-project',
  NEXT_PUBLIC_URL_AMBIENTE_SERVER: E2E_BASE_URL,
  NEXT_PUBLIC_AMBIENTE_TR_MANAGER_WEB_APP: E2E_ENV_SUFFIX,
  NEXT_PUBLIC_STORAGE_OBFUSCATION_KEY: 'e2e-storage-key',
  NEXT_PUBLIC_SEASON_DEADLINE: 'none',

  JWT_SECRET: E2E_JWT_SECRET,
  // The fixture user is an owner, so the server never reads the (fake)
  // "Usuários" tab to check access.
  OWNER_EMAILS: 'ana@e2e.test',
  GOOGLE_SHEET_USERS_TAB_NAME: 'e2e-usuarios',
  GOOGLE_SERVICE_SHEET_ID: 'e2e-placeholder',
  GOOGLE_SERVICE_ACCOUNT_EMAIL: 'e2e@placeholder.iam.gserviceaccount.com',
  GOOGLE_PRIVATE_KEY: '-----BEGIN PRIVATE KEY-----\ne2e\n-----END PRIVATE KEY-----\n',
  GOOGLE_SHEET_TAB_NAME: 'e2e',
  GOOGLE_SHEET_STATUS_DONE: 'ENTREGUE',
  GOOGLE_SHEET_STATUS_PENDING: 'NÃO ENTREGUE',
  GOOGLE_SHEET_STATUS_WRITE_MODE: 'auto',
};
