import type { NextConfig } from 'next';

const config: NextConfig = {
  transpilePackages: ['@islegrid/maps', '@islegrid/sdk'],
  poweredByHeader: false,
  // Pages hosts the frontend only; normal local Next.js behavior is unchanged.
  ...(process.env.ISLEGRID_STATIC_EXPORT === '1'
    ? { output: 'export' as const }
    : {}),
};
export default config;
