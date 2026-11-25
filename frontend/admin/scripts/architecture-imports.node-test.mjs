import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import {
  getDependencyViolation,
  inspectSource,
  isSourceFileNameAllowed,
} from './architecture-imports.mjs';

test('includes static, side-effect and re-export dependencies', () => {
  assert.deepEqual(inspectSource('sample.ts', `
    import { value } from '@/shared/value';
    import './initialize';
    export { other } from '../other';
    export type { Item } from './types';
  `).imports, ['@/shared/value', './initialize', '../other', './types']);
});

test('includes lazy imports, require and TypeScript import types', () => {
  assert.deepEqual(inspectSource('sample.tsx', `
    const Panel = dynamic(() => import('../other/panel'));
    const value = require('./value');
    type Item = import('./types').Item;
    import legacy = require('./legacy');
  `).imports, ['../other/panel', './value', './types', './legacy']);
});

test('ignores comments, strings and nonliteral module expressions', () => {
  assert.deepEqual(inspectSource('sample.ts', `
    // import { value } from './comment';
    const text = "import value from './text'";
    import(variable);
    const value = 'from';
  `).imports, []);
});

test('deduplicates dependencies', () => {
  assert.deepEqual(inspectSource('sample.ts', `
    import { value } from './value';
    export { value } from './value';
  `).imports, ['./value']);
});

test('convention checks ignore commented examples and string content', () => {
  assert.deepEqual(inspectSource('sample.ts', `
    // useState(); size: 500
    const example = 'isPager: 0';
  `), { imports: [], nativeTitles: [], hasClientDirective: false, usesClientHooks: false, hasUnboundedQuery: false });
});

test('convention checks accept leading comments and identify member hooks and query literals', () => {
  assert.deepEqual(inspectSource('sample.tsx', `
    // client view
    'use client';
    const value = React.useState('');
    const query = { 'isPager': 0 };
    const content = <span title="Tooltip">Test</span>;
  `), {
    imports: [],
    nativeTitles: [{ tag: 'span', line: 6 }],
    hasClientDirective: true,
    usesClientHooks: true,
    hasUnboundedQuery: true,
  });
});

test('routes use the feature root entry and shared layers cannot depend on features', () => {
  assert.equal(getDependencyViolation('app/(console)/page.tsx', 'features/overview/index.ts'), null);
  assert.match(getDependencyViolation('app/(console)/page.tsx', 'features/overview/components/index.ts'), /public entry/);
  assert.match(getDependencyViolation('components/ui/button.tsx', 'features/overview/index.ts'), /shared infrastructure/);
  assert.match(getDependencyViolation('features/overview/index.ts', 'app/(console)/page.tsx'), /route code/);
});

test('cross-feature reuse is limited to the allowlisted public entry', () => {
  assert.equal(getDependencyViolation('features/scheduler/view.tsx', 'features/plugins/index.ts'), null);
  assert.match(getDependencyViolation('features/scheduler/view.tsx', 'features/plugins/job-startup-order-modal.tsx'), /allowlisted/);
  assert.match(getDependencyViolation('features/resource-center/view.tsx', 'features/plugins/index.ts'), /allowlisted/);
  assert.equal(getDependencyViolation('features/plugins/index.ts', 'features/plugins/job-startup-order-modal.tsx'), null);
});

test('SDK imports are allowed from the shared API entry and generated SDK only', () => {
  assert.equal(getDependencyViolation('shared/api/index.ts', 'lib/sdk/index.ts'), null);
  assert.equal(getDependencyViolation('lib/sdk/index.ts', 'lib/sdk/job-management.ts'), null);
  assert.match(getDependencyViolation('features/overview/index.ts', 'lib/sdk/index.ts'), /generated SDK/);
  assert.match(getDependencyViolation('features/settings/api/workspace-roles.ts', 'shared/api/client.ts'), /raw API client/);
});

test('source filenames use kebab case and may have dot-separated suffixes', () => {
  assert.equal(isSourceFileNameAllowed('use-runtime-settings.ts'), true);
  assert.equal(isSourceFileNameAllowed('runtime-settings.test.tsx'), true);
  assert.equal(isSourceFileNameAllowed('RuntimeSettings.tsx'), false);
  assert.equal(isSourceFileNameAllowed('runtime_settings.tsx'), false);
});

test('checks feature boundaries for JavaScript import paths resolved to TypeScript', () => {
  const project = mkdtempSync(join(tmpdir(), 'rayflow-architecture-'));
  try {
    mkdirSync(join(project, 'src/app'), { recursive: true });
    mkdirSync(join(project, 'src/features/overview'), { recursive: true });
    writeFileSync(join(project, 'tsconfig.json'), JSON.stringify({
      compilerOptions: { module: 'ESNext', moduleResolution: 'Bundler', paths: { '@/*': ['./src/*'] } },
    }));
    writeFileSync(join(project, 'src/features/overview/view.ts'), 'export const view = 1;');
    writeFileSync(join(project, 'src/app/page.ts'), `
      import { view } from '@/features/overview/view.js';
      export { view as relative } from '../features/overview/view.js';
      export { view };
    `);

    const script = fileURLToPath(new URL('./arch-check.mjs', import.meta.url));
    const result = spawnSync(process.execPath, [script], { cwd: project, encoding: 'utf8' });
    assert.equal(result.status, 1, result.stderr);
    assert.ok(result.stderr.includes('public entry: @/features/overview/view.js'), result.stderr);
    assert.ok(result.stderr.includes('public entry: ../features/overview/view.js'), result.stderr);
  } finally {
    rmSync(project, { recursive: true, force: true });
  }
});
