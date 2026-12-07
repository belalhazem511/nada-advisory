// Flat ESLint config (ESLint 10, Next.js 16 App Router).
//
// eslint-config-next is NOT used: its dependency @typescript-eslint/types@8.75.0
// returns 404 from the npm registry at the time of writing. The Next plugin is
// used directly with the same core-web-vitals rule set, plus the TypeScript
// parser (8.74.0) so .ts/.tsx can be parsed.
import next from '@next/eslint-plugin-next';
import tsParser from '@typescript-eslint/parser';

const nextCoreWebVitals = next.configs['core-web-vitals'];

export default [
  {
    ignores: [
      '.next/**',
      'node_modules/**',
      'public/**',
      'next-env.d.ts',
      'tsconfig.tsbuildinfo',
      'package-lock.json',
    ],
  },
  {
    files: ['**/*.{js,jsx,mjs,cjs,ts,tsx}'],
    plugins: { '@next/next': next },
    rules: nextCoreWebVitals.rules ?? {},
    settings: { next: { rootDir: import.meta.dirname } },
  },
  {
    files: ['**/*.{ts,tsx,mts}'],
    languageOptions: {
      parser: tsParser,
      parserOptions: {
        ecmaVersion: 'latest',
        sourceType: 'module',
        ecmaFeatures: { jsx: true },
      },
    },
  },
];
