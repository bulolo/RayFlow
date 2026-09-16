import assert from 'node:assert/strict';
import test from 'node:test';
import { collectImportSpecifiers } from './architecture-imports.mjs';

test('includes static, side-effect and re-export dependencies', () => {
  assert.deepEqual(collectImportSpecifiers('sample.ts', `
    import { value } from '@/shared/value';
    import './initialize';
    export { other } from '../other';
    export type { Item } from './types';
  `), ['@/shared/value', './initialize', '../other', './types']);
});

test('includes lazy imports, require and TypeScript import types', () => {
  assert.deepEqual(collectImportSpecifiers('sample.tsx', `
    const Panel = dynamic(() => import('../other/panel'));
    const value = require('./value');
    type Item = import('./types').Item;
    import legacy = require('./legacy');
  `), ['../other/panel', './value', './types', './legacy']);
});

test('ignores comments, strings and nonliteral module expressions', () => {
  assert.deepEqual(collectImportSpecifiers('sample.ts', `
    // import { value } from './comment';
    const text = "import value from './text'";
    import(variable);
    const value = 'from';
  `), []);
});

test('deduplicates dependencies', () => {
  assert.deepEqual(collectImportSpecifiers('sample.ts', `
    import { value } from './value';
    export { value } from './value';
  `), ['./value']);
});

test('convention checks ignore commented examples and string content', async () => {
  const { inspectSourceConventions } = await import('./architecture-imports.mjs');
  assert.deepEqual(inspectSourceConventions('sample.ts', `
    // useState(); size: 500
    const example = 'isPager: 0';
  `), { hasClientDirective: false, usesClientHooks: false, hasUnboundedQuery: false });
});

test('convention checks accept leading comments and identify member hooks and query literals', async () => {
  const { inspectSourceConventions } = await import('./architecture-imports.mjs');
  assert.deepEqual(inspectSourceConventions('sample.tsx', `
    // client view
    'use client';
    const value = React.useState('');
    const query = { 'isPager': 0 };
  `), { hasClientDirective: true, usesClientHooks: true, hasUnboundedQuery: true });
});
