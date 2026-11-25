import fs from 'node:fs';
import path from 'node:path';
import process from 'node:process';
import ts from 'typescript';
import { getDependencyViolation, inspectSource, isSourceFileNameAllowed } from './architecture-imports.mjs';

const projectRoot = process.cwd();
const sourceRoot = path.join(projectRoot, 'src');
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
const knownSourceFiles = new Set(sourceFiles);
const tsconfigPath = path.join(projectRoot, 'tsconfig.json');
const { config, error } = ts.readConfigFile(tsconfigPath, ts.sys.readFile);
const parsedConfig = config && ts.parseJsonConfigFileContent(config, ts.sys, projectRoot, undefined, tsconfigPath);

if (error || parsedConfig.errors.length) {
  const diagnostics = error ? [error] : parsedConfig.errors;
  throw new Error(diagnostics.map(({ messageText }) => ts.flattenDiagnosticMessageText(messageText, '\n')).join('\n'));
}

const moduleResolutionCache = ts.createModuleResolutionCache(projectRoot, (file) => file, parsedConfig.options);

function resolveSourceImport(file, specifier) {
  if (!specifier.startsWith('@/') && !specifier.startsWith('.')) return null;
  const { resolvedModule } = ts.resolveModuleName(specifier, file, parsedConfig.options, ts.sys, moduleResolutionCache);
  const resolvedFile = resolvedModule && path.normalize(resolvedModule.resolvedFileName);
  return knownSourceFiles.has(resolvedFile) ? resolvedFile : null;
}

function sourceRelativePath(file) {
  return path.relative(sourceRoot, file).split(path.sep).join('/');
}

const fileNameViolations = [];
const boundaryViolations = [];
const unpagedFeatureViolations = [];
const clientDirectiveViolations = [];
const nativeTitleViolations = [];
const dependencyGraph = new Map();

for (const file of sourceFiles) {
  const fromPath = sourceRelativePath(file);
  const { imports, nativeTitles, hasClientDirective, usesClientHooks, hasUnboundedQuery } =
    inspectSource(file, fs.readFileSync(file, 'utf8'));

  if (!fromPath.startsWith('lib/sdk/') && !isSourceFileNameAllowed(path.basename(file))) {
    fileNameViolations.push(fromPath);
  }
  if (fromPath.startsWith('features/') && hasUnboundedQuery) unpagedFeatureViolations.push(fromPath);
  if (usesClientHooks && !hasClientDirective) clientDirectiveViolations.push(fromPath);
  for (const { tag, line } of nativeTitles) nativeTitleViolations.push(`${fromPath}:${line} <${tag}>`);

  const dependencies = [];
  for (const specifier of imports) {
    const target = resolveSourceImport(file, specifier);
    if (!target) continue;
    dependencies.push(target);
    const violation = getDependencyViolation(fromPath, sourceRelativePath(target));
    if (violation) boundaryViolations.push(`${fromPath} ${violation}: ${specifier}`);
  }
  dependencyGraph.set(file, dependencies);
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

const cycles = findCycles(dependencyGraph);
let failed = false;

if (fileNameViolations.length) {
  failed = true;
  console.error('Source filenames must use kebab-case with optional dot-separated suffixes:');
  for (const violation of fileNameViolations) console.error(`- ${violation}`);
}

if (unpagedFeatureViolations.length) {
  failed = true;
  console.error('Feature queries must use backend pagination or collectAllPages instead of unbounded/fixed-500 requests:');
  for (const violation of unpagedFeatureViolations) console.error(`- ${violation}`);
}

if (boundaryViolations.length) {
  failed = true;
  console.error('Source dependency violations detected:');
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
