// Cloudflare Pages: write out/_headers with the security headers for the static site.
// Embedding is allowed only for the origins in ISLEGRID_EMBED_FRAME_ANCESTORS.
import { writeFileSync } from 'node:fs';
import { resolve } from 'node:path';

const ancestors =
  (process.env.ISLEGRID_EMBED_FRAME_ANCESTORS ?? "'self'")
    .split(',')
    .map((s) => s.trim())
    .filter((s) => s && s !== '*')
    .join(' ') || "'self'";

// JamaicaHub embeds /venues/3d, so the allowed embedders apply to every page.
const headers = `/*
  X-Content-Type-Options: nosniff
  Referrer-Policy: strict-origin-when-cross-origin
  Content-Security-Policy: frame-ancestors ${ancestors}; object-src 'none'; base-uri 'self'
`;

writeFileSync(resolve(process.cwd(), 'out', '_headers'), headers);
console.log(`_headers written (embed frame-ancestors: ${ancestors})`);
