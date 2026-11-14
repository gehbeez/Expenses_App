import type { NextConfig } from 'next';

// Static export: the app runs from local files with no server (offline-first, AGENTS.md).
const config: NextConfig = {
  output: 'export',
  // Do not let `next dev` write its own AGENTS.md; the repo's AGENTS.md is the agent guide.
  agentRules: false,
  experimental: {
    // Keep prefetched route files for the session, so moving between screens keeps working
    // after the connection drops (EP-010). Opening the app offline needs EP-031.
    staleTimes: { static: 30 * 24 * 60 * 60 },
  },
  trailingSlash: true,
  transpilePackages: [
    '@expense-planner/ui',
    '@expense-planner/contracts',
    '@expense-planner/domain',
    '@expense-planner/application',
    '@expense-planner/data-access',
    '@expense-planner/sync',
  ],
};

export default config;
