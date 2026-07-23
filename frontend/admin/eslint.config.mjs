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
            name: '@/lib/sdk',
            message: 'Import generated SDK through @/shared/api so regeneration stays isolated.',
          },
          {
            name: '@/shared/api/client',
            message: 'Feature and UI code should use generated SDK exports from @/shared/api instead of customFetch.',
          },
          {
            name: '@/shared/api',
            importNames: ['apiClient', 'customFetch'],
            message: 'Feature and UI code should use generated SDK exports from @/shared/api instead of apiClient/customFetch.',
          },
        ],
        patterns: [
          {
            group: ['@/lib/sdk/*'],
            message: 'Import generated SDK through @/shared/api so regeneration stays isolated.',
          },
          {
            group: [
              '@/features/development/lib/job-labels',
              '@/features/resource-center/lib/flink-jar-usage',
              '@/features/resource-center/lib/resource-format',
            ],
            message: 'Use shared/domain for cross-feature domain labels and formatters.',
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
