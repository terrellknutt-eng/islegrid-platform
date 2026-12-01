import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  commitSha,
  deploymentUrl,
  run,
} from '../scripts/sandbox-deployment.mjs';

test('missing credentials fail without a network request', async () => {
  await assert.rejects(
    run('preflight', {}, () => {
      throw new Error('must not fetch');
    }),
    /Missing token/,
  );
});
test('Cloudflare authentication failure cannot pass preflight', async () => {
  await assert.rejects(
    run(
      'preflight',
      {
        CLOUDFLARE_API_TOKEN: 'synthetic',
        CLOUDFLARE_ACCOUNT_ID: 'a'.repeat(32),
      },
      async () => Response.json({ success: false }, { status: 403 }),
    ),
    /access denied/,
  );
});
test('a mismatched production branch is rejected', async () => {
  await assert.rejects(
    run(
      'preflight',
      {
        CLOUDFLARE_API_TOKEN: 'synthetic',
        CLOUDFLARE_ACCOUNT_ID: 'a'.repeat(32),
      },
      async () =>
        Response.json({
          success: true,
          result: {
            name: 'islegrid-sandbox-preview',
            production_branch: 'other',
          },
        }),
    ),
    /production branch/,
  );
});
test('verification accepts only deployment URLs for the intended project', () => {
  assert.equal(
    deploymentUrl('https://abc.islegrid-sandbox-preview.pages.dev'),
    'https://abc.islegrid-sandbox-preview.pages.dev',
  );
  assert.throws(() => deploymentUrl('https://other.pages.dev'));
  assert.throws(() => deploymentUrl(''));
  assert.throws(() =>
    deploymentUrl('http://abc.islegrid-sandbox-preview.pages.dev'),
  );
  assert.equal(commitSha('a'.repeat(40)), 'a'.repeat(40));
  assert.throws(() => commitSha(''));
});
