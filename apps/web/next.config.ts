import type { NextConfig } from 'next';

const frameAncestors = (process.env.ISLEGRID_EMBED_FRAME_ANCESTORS ?? "'self'")
  .split(',')
  .map((s) => s.trim())
  .filter((s) => s && s !== '*')
  .join(' ');

const config: NextConfig = {
  transpilePackages: ['@islegrid/maps', '@islegrid/sdk'],
  poweredByHeader: false,
  async headers() {
    return [
      {
        source: '/embed/:path*',
        headers: [
          {
            key: 'Content-Security-Policy',
            value: `frame-ancestors ${frameAncestors || "'self'"}; object-src 'none'; base-uri 'self'`,
          },
          { key: 'X-Content-Type-Options', value: 'nosniff' },
          {
            key: 'Referrer-Policy',
            value: 'strict-origin-when-cross-origin',
          },
        ],
      },
    ];
  },
};
export default config;
