import type { NextConfig } from 'next';

// Static export: the app runs from local files with no server (offline-first, AGENTS.md).
const config: NextConfig = {
  output: 'export',
  trailingSlash: true,
  transpilePackages: ['@expense-planner/ui', '@expense-planner/contracts'],
};

export default config;
