import type { Diagnostic } from '@codemirror/lint';
import { formatSql } from '@/features/development/lib/job-forms';

export function buildSqlDiagnostics(content: string, unresolvedPlaceholders: string[]): Diagnostic[] {
  const diagnostics: Diagnostic[] = [];
  diagnostics.push(...findBracketDiagnostics(content));
  diagnostics.push(...findQuoteDiagnostics(content));
  diagnostics.push(...findUndefinedVariableDiagnostics(content, unresolvedPlaceholders));
  diagnostics.push(...findFormatterDiagnostics(content));
  return diagnostics;
}

function findUndefinedVariableDiagnostics(content: string, unresolvedPlaceholders: string[]): Diagnostic[] {
  if (unresolvedPlaceholders.length === 0) return [];

  const diagnostics: Diagnostic[] = [];
  for (const placeholder of unresolvedPlaceholders) {
    const token = `\${${placeholder}}`;
    const index = content.indexOf(token);
    if (index >= 0) {
      diagnostics.push({
        from: index,
        to: index + token.length,
        severity: 'warning',
        message: `未定义变量 ${token}`,
      });
    }
  }
  return diagnostics;
}

function findBracketDiagnostics(content: string): Diagnostic[] {
  const stack: Array<{ char: string; pos: number }> = [];
  const diagnostics: Diagnostic[] = [];
  const pairs: Record<string, string> = { ')': '(', ']': '[', '}': '{' };

  for (let i = 0; i < content.length; i += 1) {
    const char = content[i];
    if (char === '(' || char === '[' || char === '{') {
      stack.push({ char, pos: i });
    } else if (char === ')' || char === ']' || char === '}') {
      const expected = pairs[char];
      const top = stack[stack.length - 1];
      if (!top || top.char !== expected) {
        diagnostics.push({
          from: i,
          to: i + 1,
          severity: 'error',
          message: `未匹配的 ${char}`,
        });
      } else {
        stack.pop();
      }
    }
  }

  for (const item of stack) {
    diagnostics.push({
      from: item.pos,
      to: item.pos + 1,
      severity: 'error',
      message: `未闭合的 ${item.char}`,
    });
  }

  return diagnostics;
}

function findQuoteDiagnostics(content: string): Diagnostic[] {
  const diagnostics: Diagnostic[] = [];
  let singleQuotePos = -1;
  let doubleQuotePos = -1;

  for (let i = 0; i < content.length; i += 1) {
    const char = content[i];
    const prev = content[i - 1];
    if (char === '\'' && prev !== '\\' && doubleQuotePos === -1) {
      singleQuotePos = singleQuotePos === -1 ? i : -1;
    }
    if (char === '"' && prev !== '\\' && singleQuotePos === -1) {
      doubleQuotePos = doubleQuotePos === -1 ? i : -1;
    }
  }

  if (singleQuotePos >= 0) {
    diagnostics.push({
      from: singleQuotePos,
      to: singleQuotePos + 1,
      severity: 'error',
      message: '单引号未闭合',
    });
  }
  if (doubleQuotePos >= 0) {
    diagnostics.push({
      from: doubleQuotePos,
      to: doubleQuotePos + 1,
      severity: 'error',
      message: '双引号未闭合',
    });
  }

  return diagnostics;
}

function findFormatterDiagnostics(content: string): Diagnostic[] {
  const normalized = content.trim();
  if (!normalized) return [];

  try {
    formatSql(normalized);
    return [];
  } catch (error) {
    const message = error instanceof Error ? error.message : 'SQL 存在明显语法问题';
    const position = extractErrorOffset(normalized, message);
    return [
      {
        from: position,
        to: Math.min(position + 1, normalized.length),
        severity: 'warning',
        message,
      },
    ];
  }
}

function extractErrorOffset(content: string, message: string): number {
  const lineColumnMatch = message.match(/line\s+(\d+).*column\s+(\d+)/i);
  if (!lineColumnMatch) return 0;

  const line = Number(lineColumnMatch[1]);
  const column = Number(lineColumnMatch[2]);
  if (!Number.isFinite(line) || !Number.isFinite(column) || line < 1 || column < 1) return 0;

  const lines = content.split('\n');
  let offset = 0;
  for (let i = 0; i < lines.length; i += 1) {
    if (i === line - 1) {
      return Math.min(offset + column - 1, content.length);
    }
    offset += lines[i].length + 1;
  }
  return 0;
}
