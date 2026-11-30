# Hosted frontend sandbox

The frontend can be exported for Cloudflare Pages without deploying the API or database:

```sh
npm ci
npm run check
npm run build:sandbox
```

The upload directory is `apps/web/out`. The normal `npm run dev:web` and `npm run build` commands retain their existing Next.js behavior. The country explorer reads its query parameters in a client component within Suspense, allowing the same UI to work in a static export.

The sandbox serves the existing public frontend content, licensed map boundaries and labeled demonstration data. It is not a hosted FastAPI or Supabase deployment. Do not add database credentials, service-role keys, restricted partner data or personal locations to the build environment or public assets.

## Automatic updates from main

Create a Git-connected Cloudflare Pages project for `terrellknutt-eng/islegrid-platform` with:

| Setting                        | Value                                    |
| ------------------------------ | ---------------------------------------- |
| Production branch              | `main`                                   |
| Root directory                 | Repository root                          |
| Build command                  | `npm run check && npm run build:sandbox` |
| Output directory               | `apps/web/out`                           |
| Node environment variable      | `NODE_VERSION=22.23.5`                   |
| Telemetry environment variable | `NEXT_TELEMETRY_DISABLED=1`              |
| Preview branches               | Disabled unless explicitly needed        |

After a successful push to `main`, Cloudflare builds and publishes a new version. Refreshing the stable URL then shows that version. Unsaved edits, unpushed commits and work on other branches do not update the hosted preview. A failed build leaves the previous successful deployment online.

The `_headers` file asks browsers to revalidate documents and marks the preview `noindex, nofollow`. Content-hashed JavaScript assets remain cacheable. These are caching and indexing controls, not authentication; a Pages sandbox link is public.

## Current setup status

The local static export and frontend checks pass. Cloudflare's existing Git integration belongs to a different GitHub owner, so creating the ISLE GRID Git-connected project returned error `8000011`. A repository owner must authorize Cloudflare Workers and Pages for `terrellknutt-eng/islegrid-platform` before the native automatic deployment connection can be completed.

`islegrid-sandbox-preview` is a separate direct-upload project for the initial preview. It is automatically updated on every push to `main` by `.github/workflows/deploy-sandbox.yml` once `CLOUDFLARE_API_TOKEN` (scoped to Cloudflare Pages: Edit) and `CLOUDFLARE_ACCOUNT_ID` are set in the GitHub repository's Actions secrets. Reserve the final `islegrid-sandbox` project for the native Git-connected setup; Cloudflare does not support converting an existing direct-upload project into a Git-connected project. Do not modify or disconnect the existing Jamaica Hub projects.
