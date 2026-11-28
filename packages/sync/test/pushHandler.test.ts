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
    expect(text).toBe('RpcError apply_push 400 code=23514 constraint=x');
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

  it('EP-100: names a refused constraint, still without row data', () => {
    const body = JSON.stringify({
      code: '23505',
      message: 'duplicate key value violates unique constraint "people_owner_id_idx"',
      details: 'Key (owner_id)=(0a1b2c3d-0000-4000-8000-000000000000) already exists.',
      hint: null,
    });
    const text = loggableError(new RpcError('apply_push', 409, body));
    expect(text).toBe('RpcError apply_push 409 code=23505 constraint=people_owner_id_idx');
    expect(text).not.toMatch(/0a1b2c3d/);
    const quoted = JSON.stringify({ code: '23505', message: 'constraint "Salary 123456"' });
    expect(loggableError(new RpcError('apply_push', 409, quoted))).toBe(
      'RpcError apply_push 409 code=23505',
    );
  });

  it('logs only the kind of any other error', () => {
    expect(loggableError(new Error('select records: 500 {"details":"123456"}'))).toBe('Error');
    expect(loggableError(new TypeError('x'))).toBe('TypeError');
    expect(loggableError('a string with 123456')).toBe('string');
  });
});
