import type { NextConfig } from 'next';

// EP-023 (D10): a static export with no server; the browser holds only the anon key, and every
// permission is checked by the admin functions in the database.
const config: NextConfig = {
  output: 'export',
  agentRules: false,
  trailingSlash: true,
  transpilePackages: ['@expense-planner/ui', '@expense-planner/contracts'],
};

export default config;
