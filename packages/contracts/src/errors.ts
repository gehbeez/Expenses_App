/** Error codes shared by domain, data access, sync and UI (blueprint §30). */
export const ERROR_CODES = [
  'VALIDATION_FAILED',
  'CURRENCY_MISMATCH',
  'AMOUNT_OVERFLOW',
  'VERSION_CONFLICT',
  'DUPLICATE_COMMAND',
  'NOT_FOUND',
] as const;

export type ErrorCode = (typeof ERROR_CODES)[number];
