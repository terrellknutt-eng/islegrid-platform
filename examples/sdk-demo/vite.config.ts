import { defineConfig } from 'vite';

// Isolated SDK demo (not part of the website). Browser code calls /islegrid-api, which this dev
// server proxies to the ISLE GRID API. In production, a server-side proxy would add any API key.
export default defineConfig({
  root: __dirname,
  server: {
    port: 5180,
    proxy: {
      '/islegrid-api': {
        target: process.env.ISLEGRID_API_URL ?? 'http://127.0.0.1:8000',
        rewrite: (path) => path.replace(/^\/islegrid-api/, ''),
      },
    },
  },
  build: {
    rollupOptions: {
      input: ['index.html', 'embed.html', 'react.html'].map(
        (f) => `${__dirname}/${f}`,
      ),
    },
  },
});
