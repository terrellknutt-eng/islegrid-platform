// Build @islegrid/sdk and @islegrid/maps and create npm tarballs whose exports point at compiled
// JavaScript + type declarations. Workspace development keeps using the TypeScript sources.
// Usage: node scripts/pack-sdk.mjs [outDir]
import { execFileSync } from 'node:child_process';
import {
  cpSync,
  mkdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { resolve } from 'node:path';

const root = resolve(import.meta.dirname, '..');
const out = resolve(process.argv[2] ?? resolve(root, 'dist/npm'));
mkdirSync(out, { recursive: true });

const toDist = (target) =>
  target.replace(/^\.\/src\//, './dist/').replace(/\.tsx?$/, '.js');

for (const name of ['sdk', 'maps']) {
  const dir = resolve(root, 'packages', name);
  rmSync(resolve(dir, 'dist'), { recursive: true, force: true });
  execFileSync('npx', ['tsc', '-p', resolve(dir, 'tsconfig.build.json')], {
    stdio: 'inherit',
  });
  const stage = resolve(out, `.stage-${name}`);
  rmSync(stage, { recursive: true, force: true });
  mkdirSync(stage, { recursive: true });
  cpSync(resolve(dir, 'dist'), resolve(stage, 'dist'), { recursive: true });
  const pkg = JSON.parse(readFileSync(resolve(dir, 'package.json'), 'utf8'));
  delete pkg.private;
  delete pkg.scripts;
  pkg.license = pkg.license ?? 'UNLICENSED';
  pkg.files = ['dist'];
  pkg.exports = Object.fromEntries(
    Object.entries(pkg.exports).map(([key, target]) => [
      key,
      {
        types: toDist(target).replace(/\.js$/, '.d.ts'),
        import: toDist(target),
      },
    ]),
  );
  pkg.types = pkg.exports['.'].types;
  writeFileSync(
    resolve(stage, 'package.json'),
    `${JSON.stringify(pkg, null, 2)}\n`,
  );
  execFileSync('npm', ['pack', '--pack-destination', out], {
    cwd: stage,
    stdio: 'inherit',
  });
  rmSync(stage, { recursive: true, force: true });
}
console.log(`Tarballs written to ${out}`);
