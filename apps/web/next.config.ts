import type { NextConfig } from 'next';

// Static export: the app runs from local files with no server (offline-first, AGENTS.md).
const config: NextConfig = {
  output: 'export',
  // Do not let `next dev` write its own AGENTS.md; the repo's AGENTS.md is the agent guide.
  agentRules: false,
  trailingSlash: true,
  transpilePackages: [
    '@expense-planner/ui',
    '@expense-planner/contracts',
    '@expense-planner/domain',
    '@expense-planner/application',
    '@expense-planner/data-access',
  ],
};

export default config;
