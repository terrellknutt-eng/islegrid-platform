import { existsSync } from 'node:fs';
import { delimiter, join } from 'node:path';
import { spawnSync } from 'node:child_process';

// Docker Desktop can run before its CLI has been added to the user's shell PATH.
const env = { ...process.env };
const dockerDesktopBin = '/Applications/Docker.app/Contents/Resources/bin';
const dockerOnPath = (env.PATH ?? '')
  .split(delimiter)
  .some((directory) => existsSync(join(directory, 'docker')));
if (
  process.platform === 'darwin' &&
  !dockerOnPath &&
  existsSync(join(dockerDesktopBin, 'docker'))
) {
  env.PATH = `${dockerDesktopBin}${delimiter}${env.PATH ?? ''}`;
}

const result = spawnSync('supabase', process.argv.slice(2), {
  env,
  stdio: 'inherit',
});
if (result.error) console.error(result.error.message);
process.exitCode = result.status ?? 1;
