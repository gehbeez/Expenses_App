import type { ErrorCode } from '@expense-planner/contracts';

/** A rule violation raised by a domain function, carrying a shared error code. */
export class DomainError extends Error {
  readonly code: ErrorCode;

  constructor(code: ErrorCode, message: string) {
    super(message);
    this.name = 'DomainError';
    this.code = code;
  }
}
