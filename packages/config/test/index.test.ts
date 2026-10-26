import { describe, expect, it } from 'vitest';
import { PACKAGE_SCOPE, WORKSPACE_PACKAGES } from '../src/index';

describe('workspace package set', () => {
  it('matches ADR-009 exactly', () => {
    expect([...WORKSPACE_PACKAGES].sort()).toEqual(
      ['config', 'contracts', 'data-access', 'domain', 'sync', 'test-fixtures', 'ui'].sort(),
    );
  });

  it('excludes the packages merged away by ADR-009', () => {
    expect(WORKSPACE_PACKAGES).not.toContain('validation');
    expect(WORKSPACE_PACKAGES).not.toContain('ui-tokens');
  });

  it('uses a single npm scope', () => {
    expect(PACKAGE_SCOPE).toBe('@expense-planner');
  });
});
