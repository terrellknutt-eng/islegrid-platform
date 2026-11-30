# Hosted frontend sandbox

The frontend can be exported for Cloudflare Pages without deploying the API or database:

```sh
npm ci
npm run check
npm run build:sandbox
```

The upload directory is `apps/web/out`. The normal `npm run dev:web` and `npm run build` commands retain their existing Next.js behavior. The country explorer reads its query parameters in a client component within Suspense, allowing the same UI to work in a static export.

The sandbox serves the existing public frontend content, licensed map boundaries and labeled demonstration data. It is not a hosted FastAPI or Supabase deployment. Do not add database credentials, service-role keys, restricted partner data or personal locations to the build environment or public assets.

## Automatic updates on every push

`.github/workflows/sandbox-deploy.yml` builds the static export and publishes it to the `islegrid-sandbox-preview` Cloudflare Pages project on every push:

| Push to          | Updates                                                                               |
| ---------------- | ------------------------------------------------------------------------------------- |
| `main`           | https://islegrid-sandbox-preview.pages.dev (the stable sandbox URL)                   |
| Any other branch | `https://<branch>.islegrid-sandbox-preview.pages.dev`, e.g. `codex/foo` → `codex-foo` |

The workflow runs `npm run check` before building, so a failing check or build publishes nothing and the previous deployment stays online. The run summary in GitHub Actions links the new deployment.

Only `push` events (and manual runs) deploy. Pull requests from forks never receive the Cloudflare secrets. Unsaved edits and unpushed commits do not update the sandbox. A branch must contain this workflow file for its pushes to deploy, so branches created before it reached `main` need `main` merged in first.

### One-time setup (repository owner)

The workflow skips publishing, with a notice in the run, until these two repository secrets exist:

1. In the Cloudflare dashboard, open **My Profile → API Tokens → Create Token** and choose **Create Custom Token**.
   - **Permissions:** Account · Cloudflare Pages · Edit.
   - **Account resources:** only the account that owns `islegrid-sandbox-preview`.

   Copy the token once; Cloudflare will not show it again.

2. Add the secrets in GitHub (**Settings → Secrets and variables → Actions**), or with the GitHub CLI, which prompts for each value so it never appears in shell history:

   ```sh
   gh secret set CLOUDFLARE_API_TOKEN --repo terrellknutt-eng/islegrid-platform
   gh secret set CLOUDFLARE_ACCOUNT_ID --repo terrellknutt-eng/islegrid-platform
   ```

   The account ID is shown on the Pages project's dashboard page and by `npx wrangler whoami`.

3. Push any commit, or run **Actions → Sandbox deploy → Run workflow**, and check the run summary.

Never put the token in the repository, workflow file, build environment or public assets. To revoke access, delete the token in Cloudflare; deployments then stop until a new token is added.

The `_headers` file asks browsers to revalidate documents and marks the sandbox `noindex, nofollow`. Content-hashed JavaScript assets remain cacheable. These are caching and indexing controls, not authentication; a Pages sandbox link is public.

## Alternative: Cloudflare Git integration

Cloudflare can also build directly from GitHub, but its existing Git integration belongs to a different GitHub owner, so creating a Git-connected project returned error `8000011`. A repository owner would have to authorize Cloudflare Workers and Pages for `terrellknutt-eng/islegrid-platform`. A Git-connected project must be new (for example `islegrid-sandbox`), because Cloudflare cannot convert the existing direct-upload project. The GitHub Actions workflow above avoids that dependency. Do not modify or disconnect the existing Jamaica Hub projects.
