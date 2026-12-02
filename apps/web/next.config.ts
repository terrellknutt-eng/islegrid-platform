import type { NextConfig } from 'next';

const config: NextConfig = {
  transpilePackages: ['@islegrid/maps', '@islegrid/sdk'],
  poweredByHeader: false,
};
export default config;
