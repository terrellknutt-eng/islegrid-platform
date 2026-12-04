import type { NextConfig } from 'next';

const frameAncestors = (process.env.ISLEGRID_EMBED_FRAME_ANCESTORS ?? "'self'")
  .split(',')
  .map((s) => s.trim())
  .filter((s) => s && s !== '*')
  .join(' ');

// ISLEGRID_STATIC_EXPORT=1 builds a static site for Cloudflare Pages (apps/web/out).
// Headers then come from out/_headers, written by scripts/write-pages-headers.mjs.
const staticExport = process.env.ISLEGRID_STATIC_EXPORT === '1';

const config: NextConfig = {
  ...(staticExport
    ? { output: 'export' as const, images: { unoptimized: true } }
    : {}),
  transpilePackages: ['@islegrid/maps', '@islegrid/sdk'],
  poweredByHeader: false,
  // Static export: headers come from out/_headers instead.
  ...(staticExport ? {} : { headers: nextHeaders }),
};

async function nextHeaders() {
  return [
    {
      // JamaicaHub embeds /venues/3d, so the allowed embedders apply to every page.
      source: '/:path*',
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
}

export default config;
