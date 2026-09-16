import ts from 'typescript';

/** Read dependency declarations without matching comments or ordinary string contents. */
export function collectImportSpecifiers(file, content) {
  const source = ts.createSourceFile(file, content, ts.ScriptTarget.Latest, true);
  const specifiers = new Set();

  function add(node) {
    if (node && ts.isStringLiteralLike(node)) specifiers.add(node.text);
  }

  function visit(node) {
    if (ts.isImportDeclaration(node) || ts.isExportDeclaration(node)) {
      add(node.moduleSpecifier);
    } else if (ts.isCallExpression(node)) {
      if (node.expression.kind === ts.SyntaxKind.ImportKeyword
        || (ts.isIdentifier(node.expression) && node.expression.text === 'require')) {
        add(node.arguments[0]);
      }
    } else if (ts.isImportTypeNode(node) && ts.isLiteralTypeNode(node.argument)) {
      add(node.argument.literal);
    } else if (ts.isImportEqualsDeclaration(node) && ts.isExternalModuleReference(node.moduleReference)) {
      add(node.moduleReference.expression);
    }
    ts.forEachChild(node, visit);
  }

  visit(source);
  return [...specifiers];
}

export function inspectSourceConventions(file, content) {
  const source = ts.createSourceFile(file, content, ts.ScriptTarget.Latest, true);
  const first = source.statements[0];
  const hasClientDirective = Boolean(first && ts.isExpressionStatement(first)
    && ts.isStringLiteral(first.expression) && first.expression.text === 'use client');
  let usesClientHooks = false;
  let hasUnboundedQuery = false;
  const clientHooks = new Set(['useState', 'useEffect', 'useMemo', 'useCallback', 'useRef', 'useReducer', 'useLayoutEffect', 'useEffectEvent']);

  function visit(node) {
    if (ts.isCallExpression(node)) {
      const callee = ts.isPropertyAccessExpression(node.expression) ? node.expression.name : node.expression;
      if (ts.isIdentifier(callee) && clientHooks.has(callee.text)) usesClientHooks = true;
    }
    if (ts.isPropertyAssignment(node) && (ts.isIdentifier(node.name) || ts.isStringLiteral(node.name))
      && ts.isNumericLiteral(node.initializer)) {
      const value = Number(node.initializer.text);
      if ((node.name.text === 'isPager' && value === 0) || (node.name.text === 'size' && value === 500)) {
        hasUnboundedQuery = true;
      }
    }
    if (ts.isIdentifier(node) && node.text === 'LARGE_PAGE_PARAMS') hasUnboundedQuery = true;
    ts.forEachChild(node, visit);
  }
  visit(source);
  return { hasClientDirective, usesClientHooks, hasUnboundedQuery };
}
