import { readFile, writeFile } from 'node:fs/promises';
import { pathToFileURL } from 'node:url';

const project = 'islegrid-sandbox-preview';
export function deploymentUrl(value) {
  const url = new URL(value);
  if (
    url.protocol !== 'https:' ||
    !url.hostname.endsWith(`.${project}.pages.dev`)
  ) {
    throw new Error('Missing or unexpected Cloudflare deployment URL');
  }
  return url.origin;
}

export function commitSha(value) {
  if (!/^[a-f0-9]{40}$/.test(value ?? ''))
    throw new Error('Invalid deployment commit');
  return value;
}

export async function run(mode, env = process.env, request = fetch) {
  if (mode === 'preflight') {
    const token = env.CLOUDFLARE_API_TOKEN;
    const account = env.CLOUDFLARE_ACCOUNT_ID;
    if (!token?.trim() || !/^[a-f0-9]{32}$/i.test(account ?? '')) {
      throw new Error(
        'Missing token or invalid account ID; check GitHub repository Actions secrets',
      );
    }
    const response = await request(
      `https://api.cloudflare.com/client/v4/accounts/${account}/pages/projects/${project}`,
      {
        headers: { Authorization: `Bearer ${token}` },
        signal: AbortSignal.timeout(15000),
      },
    );
    const body = await response.json();
    if (!response.ok || !body.success) {
      // Do not echo responses, account IDs, headers or credentials into Actions logs.
      throw new Error(
        'Cloudflare project access denied. Token needs Account / Cloudflare Pages / Edit on the project-owning account. See docs/sandbox-hosting.md',
      );
    }
    if (
      body.result?.name !== project ||
      body.result?.production_branch !== 'main'
    ) {
      throw new Error('Unexpected Cloudflare project or production branch');
    }
    console.log(
      'Cloudflare project read access verified; publish will verify write access.',
    );
    return;
  }
  const sha = commitSha(env.GITHUB_SHA);
  if (mode === 'stamp') {
    for (const name of [
      'index.html',
      'admin.html',
      'explore.html',
      'data.html',
      'maplibre-worker.js',
    ]) {
      if (!(await readFile(`apps/web/out/${name}`)).length)
        throw new Error(`Empty export: ${name}`);
    }
    await writeFile(
      'apps/web/out/deployment.json',
      JSON.stringify({ commit: sha, branch: env.GITHUB_REF_NAME }),
    );
    return;
  }
  if (mode !== 'verify') throw new Error('Unknown deployment operation');
  const base = deploymentUrl(env.DEPLOYMENT_URL);
  const targets =
    env.GITHUB_REF_NAME === 'main'
      ? [base, `https://${project}.pages.dev`]
      : [base];
  for (const target of targets) {
    let verified = false;
    for (let attempt = 0; attempt < 12; attempt++) {
      try {
        const response = await request(
          `${target}/deployment.json?commit=${sha}`,
          { signal: AbortSignal.timeout(10000), cache: 'no-store' },
        );
        if (response.ok && (await response.json()).commit === sha) {
          verified = true;
          break;
        }
      } catch {
        /* Retry bounded DNS/publication propagation failures. */
      }
      await new Promise((resolve) => setTimeout(resolve, 5000));
    }
    if (!verified)
      throw new Error(
        'Published commit could not be verified at the deployment URL',
      );
    for (const path of ['/', '/admin']) {
      const response = await request(`${target}${path}`, {
        signal: AbortSignal.timeout(15000),
      });
      if (!response.ok || !(await response.text()).includes('ISLE GRID'))
        throw new Error('Published application route verification failed');
    }
  }
  console.log(`Published application and commit ${sha} verified.`);
}

if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(process.argv[1]).href
) {
  run(process.argv[2]).catch((error) => {
    console.error(error.message);
    process.exitCode = 1;
  });
}
