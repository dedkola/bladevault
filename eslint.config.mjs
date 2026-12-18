import { defineConfig } from 'eslint/config'
import next from 'eslint-config-next'

// AGENTS.md: import with the `@/` alias, not `../` paths.
const parentPathImports = {
  group: ['../*', '../**'],
  message: "Import with the '@/' alias instead of a '../' path.",
}

// AGENTS.md: keep filesystem and SQLite imports out of browser code.
const serverOnlyMessage =
  'Browser code cannot use the filesystem or SQLite; call an API route or a provider action instead.'
const serverOnlyImports = [
  'fs',
  'fs/promises',
  'path',
  'os',
  'child_process',
  'crypto',
  'better-sqlite3',
  '@/lib/local-db',
  '@/lib/storage/local',
].map((name) => ({ name, message: serverOnlyMessage }))

export default defineConfig([
  {
    ignores: [
      '**/.next/**',
      '**/dist/**',
      '**/node_modules/**',
      'static-app/out/**',
      '.wrangler/**',
    ],
  },
  {
    extends: [...next],
  },
  {
    files: ['**/*.{js,cjs,mjs}'],
    rules: {
      'no-unused-vars': 'error',
    },
  },
  {
    files: ['app/**/*.{ts,tsx}', 'lib/**/*.{ts,tsx}', 'cli/**/*.ts'],
    rules: {
      'no-restricted-imports': ['error', { patterns: [parentPathImports] }],
    },
  },
  {
    // Rule options replace each other, so browser code repeats the `../` rule.
    files: ['components/**/*.{ts,tsx}', 'static-app/**/*.{ts,tsx}'],
    ignores: ['static-app/next.config.ts'],
    rules: {
      'no-restricted-imports': [
        'error',
        {
          paths: serverOnlyImports,
          patterns: [
            parentPathImports,
            { group: ['node:*'], message: serverOnlyMessage },
          ],
        },
      ],
    },
  },
])
