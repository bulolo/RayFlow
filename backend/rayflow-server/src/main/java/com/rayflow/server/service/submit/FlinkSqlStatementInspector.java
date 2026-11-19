package com.rayflow.server.service.submit;

import java.util.ArrayList;
import java.util.List;
import java.util.Locale;

public final class FlinkSqlStatementInspector {

    private FlinkSqlStatementInspector() {
    }

    public static SqlAnalysis analyze(String sql) {
        List<String> statements = new ArrayList<>();
        for (String statement : splitStatements(sql)) {
            if (!statement.isEmpty()) {
                statements.add(statement);
            }
        }

        boolean hasInsert = false;
        boolean hasSelect = false;
        boolean hasWith = false;
        int insertCount = 0;
        for (String statement : statements) {
            String type = statementType(statement);
            if ("INSERT".equals(type)) {
                hasInsert = true;
                insertCount++;
            } else if ("WITH".equals(type)) {
                hasWith = true;
                hasSelect = true;
            } else if ("SELECT".equals(type)) {
                hasSelect = true;
            }
        }

        boolean selectOnly = !hasInsert && hasSelect;
        boolean singleInsert = insertCount == 1;
        return new SqlAnalysis(statements, hasInsert, hasSelect, hasWith, selectOnly, singleInsert, insertCount);
    }

    public static List<String> splitStatements(String sql) {
        List<String> statements = new ArrayList<>();
        if (sql == null || sql.isBlank()) {
            return statements;
        }
        String executableSql = stripComments(sql);
        StringBuilder sb = new StringBuilder();
        boolean inSingleQuote = false;
        boolean inDoubleQuote = false;
        boolean inBacktick = false;
        for (int i = 0; i < executableSql.length(); i++) {
            char c = executableSql.charAt(i);
            char next = i + 1 < executableSql.length() ? executableSql.charAt(i + 1) : '\0';
            if ((inSingleQuote && c == '\'' && next == '\'')
                    || (inDoubleQuote && c == '"' && next == '"')
                    || (inBacktick && c == '`' && next == '`')
                    || (c == '\\' && (inSingleQuote || inDoubleQuote) && next != '\0')) {
                sb.append(c).append(next);
                i++;
                continue;
            }
            if (c == '\'' && !inDoubleQuote && !inBacktick) {
                inSingleQuote = !inSingleQuote;
            } else if (c == '"' && !inSingleQuote && !inBacktick) {
                inDoubleQuote = !inDoubleQuote;
            } else if (c == '`' && !inSingleQuote && !inDoubleQuote) {
                inBacktick = !inBacktick;
            }
            if (c == ';' && !inSingleQuote && !inDoubleQuote && !inBacktick) {
                if (!sb.toString().trim().isEmpty()) {
                    statements.add(sb.toString().trim());
                    sb.setLength(0);
                }
            } else {
                sb.append(c);
            }
        }
        if (!sb.toString().trim().isEmpty()) {
            statements.add(sb.toString().trim());
        }
        return statements;
    }

    private static String stripComments(String sql) {
        return stripComments(sql, true);
    }

    private static String stripComments(String sql, boolean preserveHints) {
        if (sql == null || sql.isEmpty()) {
            return "";
        }
        StringBuilder cleaned = new StringBuilder(sql.length());
        char quote = '\0';
        boolean lineComment = false;
        boolean blockComment = false;
        boolean blockHint = false;
        boolean onlyWhitespaceOnLine = true;

        for (int i = 0; i < sql.length(); i++) {
            char current = sql.charAt(i);
            char next = i + 1 < sql.length() ? sql.charAt(i + 1) : '\0';

            if (lineComment) {
                if (current == '\n') {
                    cleaned.append(current);
                    lineComment = false;
                    onlyWhitespaceOnLine = true;
                }
                continue;
            }
            if (blockComment) {
                if (blockHint && preserveHints) {
                    cleaned.append(current);
                }
                if (current == '*' && next == '/') {
                    if (blockHint && preserveHints) {
                        cleaned.append(next);
                    } else if (cleaned.length() > 0
                            && !Character.isWhitespace(cleaned.charAt(cleaned.length() - 1))) {
                        cleaned.append(' ');
                    }
                    i++;
                    blockComment = false;
                    blockHint = false;
                }
                continue;
            }
            if (quote != '\0') {
                cleaned.append(current);
                if (current == '\\' && next != '\0' && quote != '`') {
                    cleaned.append(next);
                    i++;
                } else if (current == quote && next == quote) {
                    cleaned.append(next);
                    i++;
                } else if (current == quote) {
                    quote = '\0';
                }
                onlyWhitespaceOnLine = false;
                continue;
            }
            if (current == '\'' || current == '"' || current == '`') {
                quote = current;
                cleaned.append(current);
                onlyWhitespaceOnLine = false;
                continue;
            }
            if (current == '-' && next == '-') {
                lineComment = true;
                i++;
                continue;
            }
            if (current == '#' && onlyWhitespaceOnLine) {
                lineComment = true;
                continue;
            }
            if (current == '/' && next == '*') {
                blockComment = true;
                blockHint = i + 2 < sql.length() && sql.charAt(i + 2) == '+';
                if (blockHint && preserveHints) {
                    cleaned.append(current).append(next);
                }
                i++;
                continue;
            }

            cleaned.append(current);
            if (current == '\n') {
                onlyWhitespaceOnLine = true;
            } else if (!Character.isWhitespace(current)) {
                onlyWhitespaceOnLine = false;
            }
        }
        return cleaned.toString();
    }

    public static String statementType(String statement) {
        String normalized = statement == null ? "" : statement.trim();
        if (normalized.isEmpty()) {
            return "EMPTY";
        }
        int end = normalized.length();
        for (int i = 0; i < normalized.length(); i++) {
            if (Character.isWhitespace(normalized.charAt(i))) {
                end = i;
                break;
            }
        }
        return normalized.substring(0, Math.max(end, 1)).toUpperCase(Locale.ROOT);
    }

    public static boolean containsDropTable(String sql) {
        return splitStatements(sql).stream().anyMatch(FlinkSqlStatementInspector::isDropTableStatement);
    }

    private static boolean isDropTableStatement(String statement) {
        String executable = stripComments(statement, false).trim();
        return executable.matches("(?is)DROP\\s+(?:(?:TEMPORARY|TEMP)\\s+)?TABLE(?:\\s|$).*");
    }

    public static String setOptionValue(String statement, String optionKey) {
        if (!"SET".equals(statementType(statement)) || optionKey == null) {
            return null;
        }
        String expression = statement.trim().substring(3).trim();
        int equalsIndex = expression.indexOf('=');
        if (equalsIndex < 1) {
            return null;
        }
        String key = stripOptionToken(expression.substring(0, equalsIndex));
        if (!optionKey.equalsIgnoreCase(key)) {
            return null;
        }
        return stripOptionToken(expression.substring(equalsIndex + 1));
    }

    private static String stripOptionToken(String value) {
        String normalized = value.trim().replaceFirst(";+\\s*$", "");
        if (normalized.length() < 2) {
            return normalized;
        }
        char first = normalized.charAt(0);
        char last = normalized.charAt(normalized.length() - 1);
        if (first == last && (first == '\'' || first == '"' || first == '`')) {
            return normalized.substring(1, normalized.length() - 1).trim();
        }
        return normalized;
    }

    public record SqlAnalysis(
            List<String> statements,
            boolean hasInsert,
            boolean hasSelect,
            boolean hasWith,
            boolean selectOnly,
            boolean singleInsert,
            int insertCount
    ) {
    }
}
