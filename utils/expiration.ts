/**
 * Global application expiration configuration.
 * Currently disabled so the application remains accessible without a date cutoff.
 */
export const APP_EXPIRATION_ENABLED = false;
export const APP_EXPIRATION_DATE_STR = 'None';
export const APP_EXPIRATION_TIMESTAMP = Number.MAX_SAFE_INTEGER;

/**
 * Checks whether the application has passed its expiration cutoff.
 * Always returns false while expiration enforcement is disabled.
 */
export function isAppExpired(): boolean {
  if (!APP_EXPIRATION_ENABLED) return false;
  return Date.now() > APP_EXPIRATION_TIMESTAMP;
}

/**
 * Returns current expiration status and days remaining.
 */
export function getAppExpirationDetails(): {
  isExpired: boolean;
  expiryDateStr: string;
  daysRemaining: number;
} {
  if (!APP_EXPIRATION_ENABLED) {
    return {
      isExpired: false,
      expiryDateStr: APP_EXPIRATION_DATE_STR,
      daysRemaining: Number.MAX_SAFE_INTEGER,
    };
  }

  const now = Date.now();
  const isExpired = now > APP_EXPIRATION_TIMESTAMP;
  const daysRemaining = isExpired
    ? 0
    : Math.max(0, Math.ceil((APP_EXPIRATION_TIMESTAMP - now) / (1000 * 60 * 60 * 24)));

  return {
    isExpired,
    expiryDateStr: APP_EXPIRATION_DATE_STR,
    daysRemaining,
  };
}
