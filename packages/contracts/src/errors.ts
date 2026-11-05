/**
 * Error codes shared by domain, data access, sync, API and UI. The first eight are the
 * blueprint §35 API envelope codes; CURRENCY_MISMATCH and AMOUNT_OVERFLOW are more
 * specific domain codes for money rules (ADR-001). UPGRADE_REQUIRED: the data was written by a
 * newer app and this one cannot change it (ADR-018).
 */
export const ERROR_CODES = [
  'VALIDATION_ERROR',
  'UNAUTHORIZED',
  'FORBIDDEN',
  'NOT_FOUND',
  'VERSION_CONFLICT',
  'IDEMPOTENCY_REPLAY',
  'RATE_LIMITED',
  'INTERNAL_ERROR',
  'CURRENCY_MISMATCH',
  'AMOUNT_OVERFLOW',
  'UPGRADE_REQUIRED',
] as const;

export type ErrorCode = (typeof ERROR_CODES)[number];
