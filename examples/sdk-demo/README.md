# ISLE GRID SDK demo (isolated)

A standalone example app, separate from `apps/web`. It exercises the `<islegrid-map>` web component, the iframe embed and the React components against a local ISLE GRID API.

```sh
npm run dev:api
npx vite --config examples/sdk-demo/vite.config.ts
```

Start the API first (`npm run dev:api`) in another terminal. Then open:

- http://127.0.0.1:5180/ for the web component and the iframe;
- http://127.0.0.1:5180/react.html for the React components.

Browser code only calls `/islegrid-api`, which the dev server proxies to the API. Set `ISLEGRID_API_URL` to point the proxy somewhere else. A production integration uses a server-side proxy that adds the API key; keys never go in browser code.
