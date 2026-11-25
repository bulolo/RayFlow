import { defineConfig, globalIgnores } from 'eslint/config';
import nextVitals from 'eslint-config-next/core-web-vitals';
import nextTypescript from 'eslint-config-next/typescript';

export default defineConfig([
  ...nextVitals,
  ...nextTypescript,
  {
    files: ['src/app/**/*.{ts,tsx}', 'src/components/**/*.{ts,tsx}', 'src/features/**/*.{ts,tsx}'],
    rules: {
      'no-restricted-imports': ['error', {
        paths: [
          {
            name: '@/shared/api',
            importNames: ['apiClient', 'customFetch'],
            message: 'Feature and UI code should use generated SDK exports from @/shared/api instead of apiClient/customFetch.',
          },
        ],
      }],
    },
  },
  globalIgnores([
    '.next/**',
    '.pnpm-store/**',
    'dist/**',
    'node_modules/**',
    'out/**',
    'coverage/**',
    '*.tsbuildinfo',
  ]),
]);
