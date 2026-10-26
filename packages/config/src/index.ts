/** Workspace packages approved by ADR-009. */
export const WORKSPACE_PACKAGES = [
  'domain',
  'contracts',
  'data-access',
  'sync',
  'ui',
  'test-fixtures',
  'config',
] as const;

export type WorkspacePackage = (typeof WORKSPACE_PACKAGES)[number];

export const PACKAGE_SCOPE = '@expense-planner';
