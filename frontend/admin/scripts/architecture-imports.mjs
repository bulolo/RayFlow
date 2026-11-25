import ts from 'typescript';

const infrastructureLayers = new Set(['components', 'hooks', 'lib', 'shared', 'stores']);
const pluginConsumers = new Set(['development', 'platform', 'scheduler', 'settings']);

// Paths are relative to src and use forward slashes.
export function getDependencyViolation(fromPath, targetPath) {
  const [fromLayer, fromFeature] = fromPath.split('/');
  const [targetLayer, targetFeature] = targetPath.split('/');

  if (targetPath.startsWith('lib/sdk/')
    && !fromPath.startsWith('lib/sdk/')
    && fromPath !== 'shared/api/index.ts') {
    return 'imports generated SDK directly';
  }

  if (targetPath === 'shared/api/client.ts' && ['app', 'components', 'features'].includes(fromLayer)) {
    return 'imports the raw API client directly';
  }

  if (infrastructureLayers.has(fromLayer) && ['app', 'features'].includes(targetLayer)) {
    return 'depends on feature or route code from shared infrastructure';
  }

  if (fromLayer === 'features' && targetLayer === 'app') {
    return 'depends on route code from a feature';
  }

  if (fromLayer === 'app' && targetLayer === 'features'
    && targetPath !== `features/${targetFeature}/index.ts`
    && targetPath !== `features/${targetFeature}/index.tsx`) {
    return 'imports a feature outside its public entry';
  }

  if (fromLayer === 'features' && targetLayer === 'features' && fromFeature !== targetFeature) {
    if (targetPath === 'features/plugins/index.ts' && pluginConsumers.has(fromFeature)) return null;
    return 'imports another feature without an allowlisted public entry';
  }

  return null;
}

export function isSourceFileNameAllowed(name) {
  return /^[a-z0-9]+(?:-[a-z0-9]+)*(?:\.[a-z0-9]+(?:-[a-z0-9]+)*)*\.tsx?$/.test(name);
}

const clientHooks = new Set([
  'useState', 'useEffect', 'useMemo', 'useCallback', 'useRef', 'useReducer',
  'useLayoutEffect', 'useEffectEvent', 'useSyncExternalStore', 'useDeferredValue',
]);

export function inspectSource(file, content) {
  const source = ts.createSourceFile(file, content, ts.ScriptTarget.Latest, true);
  const imports = new Set();
  const nativeTitles = [];
  const first = source.statements[0];
  const hasClientDirective = Boolean(first && ts.isExpressionStatement(first)
    && ts.isStringLiteral(first.expression) && first.expression.text === 'use client');
  let usesClientHooks = false;
  let hasUnboundedQuery = false;

  function addImport(node) {
    if (node && ts.isStringLiteralLike(node)) imports.add(node.text);
  }

  function visit(node) {
    if (ts.isImportDeclaration(node) || ts.isExportDeclaration(node)) {
      addImport(node.moduleSpecifier);
    } else if (ts.isCallExpression(node)) {
      const expression = node.expression;
      const callee = ts.isPropertyAccessExpression(expression) ? expression.name : expression;
      if (expression.kind === ts.SyntaxKind.ImportKeyword || (ts.isIdentifier(expression) && expression.text === 'require')) {
        addImport(node.arguments[0]);
      }
      if (ts.isIdentifier(callee) && clientHooks.has(callee.text)) usesClientHooks = true;
    } else if (ts.isImportTypeNode(node) && ts.isLiteralTypeNode(node.argument)) {
      addImport(node.argument.literal);
    } else if (ts.isImportEqualsDeclaration(node) && ts.isExternalModuleReference(node.moduleReference)) {
      addImport(node.moduleReference.expression);
    } else if (ts.isPropertyAssignment(node) && (ts.isIdentifier(node.name) || ts.isStringLiteral(node.name))
      && ts.isNumericLiteral(node.initializer)) {
      const value = Number(node.initializer.text);
      if ((node.name.text === 'isPager' && value === 0) || (node.name.text === 'size' && value === 500)) {
        hasUnboundedQuery = true;
      }
    } else if (ts.isIdentifier(node) && node.text === 'LARGE_PAGE_PARAMS') {
      hasUnboundedQuery = true;
    } else if (ts.isJsxOpeningElement(node) || ts.isJsxSelfClosingElement(node)) {
      const tag = node.tagName.getText(source);
      if (/^[a-z]/.test(tag)) {
        const title = node.attributes.properties.find(
          (attribute) => ts.isJsxAttribute(attribute) && attribute.name.getText(source) === 'title',
        );
        if (title) {
          const { line } = source.getLineAndCharacterOfPosition(title.getStart(source));
          nativeTitles.push({ tag, line: line + 1 });
        }
      }
    }
    ts.forEachChild(node, visit);
  }

  visit(source);
  return { imports: [...imports], nativeTitles, hasClientDirective, usesClientHooks, hasUnboundedQuery };
}
