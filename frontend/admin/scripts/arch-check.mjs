import fs from 'node:fs';
import path from 'node:path';
import process from 'node:process';
import { createRequire } from 'node:module';
import { collectImportSpecifiers, inspectSourceConventions } from './architecture-imports.mjs';

const require = createRequire(import.meta.url);
const ts = require('typescript');

const projectRoot = process.cwd();
const sourceRoot = path.join(projectRoot, 'src');
const featureRoot = path.join(sourceRoot, 'features');
const sourceExtensions = ['.ts', '.tsx'];
const ignoredSegments = new Set(['.next', 'coverage', 'dist', 'node_modules', 'out']);

function walkFiles(directory, files = []) {
  for (const entry of fs.readdirSync(directory, { withFileTypes: true })) {
    if (ignoredSegments.has(entry.name)) continue;
    const entryPath = path.join(directory, entry.name);
    if (entry.isDirectory()) {
      walkFiles(entryPath, files);
    } else if (sourceExtensions.includes(path.extname(entry.name))) {
      files.push(entryPath);
    }
  }
  return files;
}

const sourceFiles = walkFiles(sourceRoot).sort();
const sourceFileSet = new Set(sourceFiles.map((file) => path.resolve(file)));

function resolveSourceImport(fromFile, specifier) {
  let resolvedBase;
  if (specifier.startsWith('@/')) {
    resolvedBase = path.join(sourceRoot, specifier.slice(2));
  } else if (specifier.startsWith('.')) {
    resolvedBase = path.resolve(path.dirname(fromFile), specifier);
  } else {
    return null;
  }

  const candidates = [
    resolvedBase,
    `${resolvedBase}.ts`,
    `${resolvedBase}.tsx`,
    path.join(resolvedBase, 'index.ts'),
    path.join(resolvedBase, 'index.tsx'),
  ];
  return candidates.map((candidate) => path.resolve(candidate)).find((candidate) => sourceFileSet.has(candidate)) ?? null;
}

const importsByFile = new Map(sourceFiles.map((file) => [
  file,
  collectImportSpecifiers(file, fs.readFileSync(file, 'utf8')),
]));

function importSpecifiers(file) {
  return importsByFile.get(file) ?? [];
}

function featureOwner(file) {
  const relative = path.relative(featureRoot, file);
  return relative.startsWith(`..${path.sep}`) || path.isAbsolute(relative)
    ? null
    : relative.split(path.sep)[0];
}

// These composition screens intentionally embed the plugins public entry point.
const sharedFeatureEntries = new Map([
  ['plugins/index.ts', new Set(['platform', 'settings'])],
]);

function checkFeatureBoundaries() {
  const violations = [];
  for (const file of sourceFiles) {
    const owner = featureOwner(file);
    if (!owner) continue;
    for (const specifier of importSpecifiers(file)) {
      const target = resolveSourceImport(file, specifier);
      const targetOwner = target ? featureOwner(target) : null;
      const allowedConsumers = target ? sharedFeatureEntries.get(path.relative(featureRoot, target).split(path.sep).join('/')) : null;
      if (targetOwner && targetOwner !== owner && !allowedConsumers?.has(owner)) {
        violations.push(`${path.relative(projectRoot, file)} imports ${specifier}`);
      }
    }
  }
  return violations;
}

function checkLayerBoundaries() {
  const violations = [];
  for (const file of sourceFiles) {
    const relative = path.relative(sourceRoot, file);
    for (const specifier of importSpecifiers(file)) {
      const target = resolveSourceImport(file, specifier);
      if (!target) continue;
      const targetRelative = path.relative(sourceRoot, target);
      const targetLayer = targetRelative.split(path.sep)[0];
      if (relative.startsWith(`shared${path.sep}`) && ['features', 'app'].includes(targetLayer)) {
        violations.push(`${relative} imports ${specifier}`);
      }
      if (relative !== path.join('shared', 'api', 'index.ts')
        && !relative.startsWith(path.join('lib', 'sdk') + path.sep)
        && targetRelative.startsWith(path.join('lib', 'sdk') + path.sep)) {
        violations.push(`${relative} imports generated SDK directly: ${specifier}`);
      }
    }
  }
  return violations;
}

function checkUnboundedFeatureQueries() {
  const violations = [];
  for (const file of sourceFiles.filter((sourceFile) => sourceFile.startsWith(featureRoot))) {
    const content = fs.readFileSync(file, 'utf8');
    if (inspectSourceConventions(file, content).hasUnboundedQuery) {
      violations.push(path.relative(projectRoot, file));
    }
  }
  return violations;
}

function buildDependencyGraph() {
  const graph = new Map();
  for (const file of sourceFiles) {
    const dependencies = [];
    for (const specifier of importSpecifiers(file)) {
      const resolved = resolveSourceImport(file, specifier);
      if (resolved) dependencies.push(resolved);
    }
    graph.set(path.resolve(file), dependencies);
  }
  return graph;
}

function findCycles(graph) {
  const cycles = [];
  const stack = [];
  const visiting = new Set();
  const visited = new Set();

  function visit(file) {
    if (visiting.has(file)) {
      const start = stack.indexOf(file);
      if (start >= 0) {
        cycles.push(stack.slice(start).concat(file));
      }
      return;
    }
    if (visited.has(file)) return;

    visiting.add(file);
    stack.push(file);
    for (const dependency of graph.get(file) ?? []) {
      visit(dependency);
    }
    stack.pop();
    visiting.delete(file);
    visited.add(file);
  }

  for (const file of graph.keys()) {
    visit(file);
  }

  return cycles;
}

function checkClientDirectives() {
  const violations = [];
  for (const file of sourceFiles) {
    const content = fs.readFileSync(file, 'utf8');
    const { usesClientHooks, hasClientDirective } = inspectSourceConventions(file, content);
    if (usesClientHooks && !hasClientDirective) violations.push(path.relative(projectRoot, file));
  }

  return violations;
}

function checkNativeTitleAttributes() {
  const violations = [];
  for (const file of sourceFiles.filter((sourceFile) => sourceFile.endsWith('.tsx'))) {
    const content = fs.readFileSync(file, 'utf8');
    const source = ts.createSourceFile(file, content, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);

    function visit(node) {
      if (ts.isJsxOpeningElement(node) || ts.isJsxSelfClosingElement(node)) {
        const tagName = node.tagName.getText(source);
        if (/^[a-z]/.test(tagName)) {
          const titleAttribute = node.attributes.properties.find(
            (attribute) => ts.isJsxAttribute(attribute) && attribute.name.getText(source) === 'title',
          );
          if (titleAttribute) {
            const position = source.getLineAndCharacterOfPosition(titleAttribute.getStart(source));
            violations.push(`${path.relative(projectRoot, file)}:${position.line + 1} <${tagName}>`);
          }
        }
      }
      ts.forEachChild(node, visit);
    }

    visit(source);
  }
  return violations;
}

const boundaryViolations = checkFeatureBoundaries();
const layerBoundaryViolations = checkLayerBoundaries();
const unpagedFeatureViolations = checkUnboundedFeatureQueries();
const cycles = findCycles(buildDependencyGraph());
const clientDirectiveViolations = checkClientDirectives();
const nativeTitleViolations = checkNativeTitleAttributes();
let failed = false;

if (layerBoundaryViolations.length) {
  failed = true;
  console.error('Layer dependency violations detected:');
  for (const violation of layerBoundaryViolations) console.error(`- ${violation}`);
}

if (unpagedFeatureViolations.length) {
  failed = true;
  console.error('Feature queries must use backend pagination or collectAllPages instead of unbounded/fixed-500 requests:');
  for (const violation of unpagedFeatureViolations) console.error(`- ${violation}`);
}

if (boundaryViolations.length) {
  failed = true;
  console.error('Cross-feature imports are not allowed from feature internals:');
  for (const violation of boundaryViolations) console.error(`- ${violation}`);
}

if (cycles.length) {
  failed = true;
  console.error('Source import cycles detected:');
  for (const cycle of cycles.slice(0, 20)) {
    console.error(`- ${cycle.map((file) => path.relative(sourceRoot, file)).join(' -> ')}`);
  }
  if (cycles.length > 20) {
    console.error(`...and ${cycles.length - 20} more`);
  }
}

if (clientDirectiveViolations.length) {
  failed = true;
  console.error("Files using React client hooks must start with 'use client':");
  for (const violation of clientDirectiveViolations) console.error(`- ${violation}`);
}

if (nativeTitleViolations.length) {
  failed = true;
  console.error('Native browser title tooltips are not allowed; use the project Tooltip component:');
  for (const violation of nativeTitleViolations) console.error(`- ${violation}`);
}

if (failed) {
  process.exit(1);
}

console.log('Architecture checks passed.');
