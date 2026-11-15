import { describe, expect, it } from 'vitest';
import { RpcError } from '../src/postgrestReader.ts';
import { loggableError } from '../src/pushHandler.ts';

// EP-025 security review: the sync-push log never carries row values.
describe('loggableError', () => {
  it('keeps the call, status and code of a database error, never its details', () => {
    const body = JSON.stringify({
      code: '23514',
      message: 'new row for relation "records" violates check constraint "x"',
      details: 'Failing row contains (Salary, 123456, secret note)',
      hint: null,
    });
    const text = loggableError(new RpcError('apply_push', 400, body));
    expect(text).toBe('RpcError apply_push 400 code=23514');
    expect(text).not.toMatch(/Salary|123456|secret/);
  });

  it('keeps nothing of a body that is not JSON, or of an unexpected code', () => {
    expect(loggableError(new RpcError('apply_push', 500, 'amount 123456 for Salary'))).toBe(
      'RpcError apply_push 500 code=unknown',
    );
    const odd = JSON.stringify({ code: 'Failing row contains (123456)' });
    expect(loggableError(new RpcError('apply_push', 400, odd))).toBe(
      'RpcError apply_push 400 code=unknown',
    );
  });

  it('logs only the kind of any other error', () => {
    expect(loggableError(new Error('select records: 500 {"details":"123456"}'))).toBe('Error');
    expect(loggableError(new TypeError('x'))).toBe('TypeError');
    expect(loggableError('a string with 123456')).toBe('string');
  });
});
