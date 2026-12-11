/** AUTH-3: lock the account for 15 minutes after 5 failed sign-in attempts. */
export const MAX_FAILED_ATTEMPTS = 5;
export const LOCKOUT_DURATION_MS = 15 * 60_000;
