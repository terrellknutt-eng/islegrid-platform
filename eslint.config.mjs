import nextVitals from 'eslint-config-next/core-web-vitals';
import tseslint from 'typescript-eslint';

const config = [
  {
    ignores: [
      '**/.next/**',
      '**/node_modules/**',
      '**/dist/**',
      'apps/web/out/**',
      '.venv/**',
      '**/next-env.d.ts',
      'supabase/.temp/**',
    ],
  },
  ...nextVitals,
  ...tseslint.configs.recommended,
  { settings: { next: { rootDir: 'apps/web/' } } },
];

export default config;
