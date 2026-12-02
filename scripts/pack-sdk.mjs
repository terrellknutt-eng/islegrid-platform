// Build @islegrid/sdk and @islegrid/maps and create npm tarballs whose exports point at compiled
// JavaScript + type declarations + isolated CSS. Workspace development keeps using TypeScript sources.
// Enforces zero synthetic/fixture leakage in packaged tarballs.
// Usage: node scripts/pack-sdk.mjs [outDir]
import { execFileSync } from 'node:child_process';
import {
  cpSync,
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  rmSync,
  statSync,
  writeFileSync,
} from 'node:fs';
import { dirname, resolve } from 'node:path';

const root = resolve(import.meta.dirname, '..');
const out = resolve(process.argv[2] ?? resolve(root, 'dist/npm'));
mkdirSync(out, { recursive: true });

function rewriteRelativeJsExtensions(dir) {
  for (const entry of readdirSync(dir)) {
    const full = resolve(dir, entry);
    if (statSync(full).isDirectory()) {
      rewriteRelativeJsExtensions(full);
    } else if (full.endsWith('.js')) {
      const src = readFileSync(full, 'utf8');
      const rewritten = src.replace(
        /(from\s+['"]|import\s*\(\s*['"])(\.\.?\/[^'"]+)(['"])/g,
        (match, prefix, spec, suffix) => {
          if (/\.(js|mjs|cjs|json|css)$/.test(spec)) return match;
          const asFile = resolve(dirname(full), `${spec}.js`);
          if (existsSync(asFile)) return `${prefix}${spec}.js${suffix}`;
          const asIndex = resolve(dirname(full), spec, 'index.js');
          if (existsSync(asIndex)) return `${prefix}${spec}/index.js${suffix}`;
          return match;
        },
      );
      if (rewritten !== src) writeFileSync(full, rewritten);
    }
  }
}

const toDist = (target) => {
  if (target.endsWith('.css')) return target.replace(/^\.\/src\//, './dist/');
  return target.replace(/^\.\/src\//, './dist/').replace(/\.tsx?$/, '.js');
};

const FORBIDDEN_TARBALL_PATTERNS = [
  /FICTIONAL_DEMO_VENUE/,
  /SYN-JM-DEMO-001/,
  /synthetic_events\.csv/,
];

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
  rewriteRelativeJsExtensions(resolve(stage, 'dist'));

  // Copy isolated CSS assets for @islegrid/maps.
  const srcStyles = resolve(dir, 'src/styles/venue-embed.css');
  if (existsSync(srcStyles)) {
    mkdirSync(resolve(stage, 'dist/styles'), { recursive: true });
    cpSync(srcStyles, resolve(stage, 'dist/styles/venue-embed.css'));
  }

  // Strip synthetic simulation module from @islegrid/sdk distribution tarball.
  if (name === 'sdk') {
    for (const simFile of [
      resolve(stage, 'dist/simulation.js'),
      resolve(stage, 'dist/simulation.d.ts'),
    ]) {
      if (existsSync(simFile)) rmSync(simFile, { force: true });
    }
    for (const idxFile of [
      resolve(stage, 'dist/index.js'),
      resolve(stage, 'dist/index.d.ts'),
    ]) {
      if (existsSync(idxFile)) {
        const cleaned = readFileSync(idxFile, 'utf8').replace(
          /^export \* from ['"]\.\/simulation(?:\.js)?['"];?\r?\n?/gm,
          '',
        );
        writeFileSync(idxFile, cleaned);
      }
    }
  }

  const pkg = JSON.parse(readFileSync(resolve(dir, 'package.json'), 'utf8'));
  delete pkg.private;
  delete pkg.scripts;
  pkg.license = pkg.license ?? 'UNLICENSED';
  pkg.files = ['dist'];
  if (Array.isArray(pkg.sideEffects)) {
    pkg.sideEffects = pkg.sideEffects.filter((s) => s.startsWith('./dist/'));
  }
  pkg.exports = Object.fromEntries(
    Object.entries(pkg.exports).map(([key, target]) => {
      const distTarget = toDist(target);
      if (distTarget.endsWith('.css')) {
        return [key, distTarget];
      }
      return [
        key,
        {
          types: distTarget.replace(/\.js$/, '.d.ts'),
          import: distTarget,
        },
      ];
    }),
  );
  pkg.types = pkg.exports['.'].types;
  writeFileSync(
    resolve(stage, 'package.json'),
    `${JSON.stringify(pkg, null, 2)}\n`,
  );

  const tarballName = execFileSync('npm', ['pack', '--pack-destination', out], {
    cwd: stage,
    encoding: 'utf8',
  })
    .trim()
    .split('\n')
    .at(-1);

  const tarballPath = resolve(out, tarballName);
  const tarContents = execFileSync('tar', ['-xOzf', tarballPath], {
    encoding: 'utf8',
  });
  for (const pattern of FORBIDDEN_TARBALL_PATTERNS) {
    if (pattern.test(tarContents)) {
      throw new Error(
        `Refusing to pack ${tarballName}: forbidden fixture pattern matched (${pattern}).`,
      );
    }
  }

  rmSync(stage, { recursive: true, force: true });
}
console.log(`Verified tarballs written to ${out}`);
