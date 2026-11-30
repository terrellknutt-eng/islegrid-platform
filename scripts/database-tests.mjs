import {
  mkdtempSync,
  readFileSync,
  readdirSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';

const root = fileURLToPath(new URL('../', import.meta.url));
const tests = join(root, 'supabase/tests');
const fixture = join(root, 'database/seeds/development.sql');
const temporary = mkdtempSync(join(tmpdir(), 'islegrid-db-tests-'));

try {
  // Supabase mounts test files, not the whole repository. Inline the shared
  // synthetic fixture into temporary SQL so tests and manual seeds stay aligned.
  for (const name of readdirSync(tests).filter((name) =>
    name.endsWith('.sql'),
  )) {
    const sql = readFileSync(join(tests, name), 'utf8').replace(
      /^\\ir\s+(.+)$/gm,
      (_, relative) => {
        if (resolve(tests, relative.trim()) !== fixture) {
          throw new Error('Unexpected SQL fixture include');
        }
        return readFileSync(fixture, 'utf8');
      },
    );
    writeFileSync(join(temporary, name), sql);
  }
  const result = spawnSync(
    process.execPath,
    [join(root, 'scripts/supabase.mjs'), 'test', 'db', temporary],
    { cwd: root, stdio: 'inherit' },
  );
  if (result.error) console.error(result.error.message);
  process.exitCode = result.status ?? 1;
} finally {
  rmSync(temporary, { recursive: true, force: true });
}
