package com.rayflow.server.service.submit;

import java.util.ArrayList;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Locale;
import java.util.Set;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

/** Extracts persisted table-level edges from SQL job definitions at save time. */
public final class FlinkSqlLineageExtractor {
    private static final String IDENTIFIER = "(?:`(?:``|[^`])+`|\\\"(?:\\\"\\\"|[^\\\"])+\\\"|[\\p{L}_][\\p{L}\\p{N}_$-]*)";
    private static final String TABLE = IDENTIFIER + "(?:\\s*\\.\\s*" + IDENTIFIER + "){0,2}";
    private static final Pattern TARGET = Pattern.compile("(?is)\\bINSERT\\s+(?:(?:OVERWRITE\\s+INTO)|(?:INTO)|(?:OVERWRITE))\\s+(?:TABLE\\s+)?(" + TABLE + ")");
    private static final Pattern CREATE_TABLE_TARGET = Pattern.compile("(?is)\\bCREATE\\s+(?:OR\\s+REPLACE\\s+)?(?:TEMPORARY\\s+)?TABLE\\s+(?:IF\\s+NOT\\s+EXISTS\\s+)?(" + TABLE + ")");
    private static final Pattern CTAS_QUERY = Pattern.compile("(?is)\\bAS\\s+(?=(?:SELECT|WITH|VALUES)\\b)");
    private static final Pattern SOURCE = Pattern.compile("(?is)\\b(?:FROM|JOIN)\\s+(" + TABLE + ")");
    private static final Pattern SOURCE_ALIAS = Pattern.compile("(?is)^\\s+(?:AS\\s+)?(" + IDENTIFIER + ")(?![\\p{L}\\p{N}_$])");
    private static final Pattern CTE = Pattern.compile("(?is)(?:\\bWITH\\s+(?:RECURSIVE\\s+)?|,\\s*)(" + IDENTIFIER + ")(?:\\s*\\([^)]*\\))?\\s+AS\\s*\\(");
    private static final Set<String> SOURCE_ALIAS_KEYWORDS = Set.of(
            "ON", "WHERE", "GROUP", "ORDER", "HAVING", "JOIN", "LEFT", "RIGHT", "FULL", "INNER",
            "CROSS", "UNION", "LATERAL", "TABLESAMPLE", "PARTITION", "FETCH", "LIMIT", "QUALIFY");

    private FlinkSqlLineageExtractor() { }

    public static List<Edge> extract(String sql) {
        List<String> statements = FlinkSqlStatementInspector.splitStatements(sql);
        List<Edge> edges = new ArrayList<>();
        for (int i = 0; i < statements.size(); i++) {
            String statement = statements.get(i);
            String visibleSql = maskStringLiterals(statement);
            Matcher targetMatcher = TARGET.matcher(visibleSql);
            if (!targetMatcher.find()) {
                Matcher createTableMatcher = CREATE_TABLE_TARGET.matcher(visibleSql);
                if (!createTableMatcher.find()) continue;
                Matcher ctasMatcher = CTAS_QUERY.matcher(visibleSql);
                if (!ctasMatcher.find(createTableMatcher.end())) continue;
                targetMatcher = createTableMatcher;
            }
            String target = normalize(targetMatcher.group(1));
            Set<String> ctes = new LinkedHashSet<>();
            Matcher cteMatcher = CTE.matcher(visibleSql);
            while (cteMatcher.find()) ctes.add(normalize(cteMatcher.group(1)));
            List<String> sources = new ArrayList<>();
            Set<String> aliases = new LinkedHashSet<>();
            Matcher sourceMatcher = SOURCE.matcher(visibleSql);
            while (sourceMatcher.find()) {
                String source = normalize(sourceMatcher.group(1));
                int nextToken = sourceMatcher.end();
                while (nextToken < visibleSql.length() && Character.isWhitespace(visibleSql.charAt(nextToken))) nextToken++;
                if (nextToken < visibleSql.length() && visibleSql.charAt(nextToken) == '(') continue;
                sources.add(source);
                String alias = sourceAlias(visibleSql, sourceMatcher.end());
                if (alias != null) aliases.add(alias);
            }
            for (String source : sources) {
                if (!ctes.contains(source) && !source.equals(target) && !isAliasQualifiedColumn(source, aliases)) {
                    Edge edge = new Edge(source, target, i + 1);
                    if (!edges.contains(edge)) edges.add(edge);
                }
            }
        }
        return List.copyOf(edges);
    }

    private static String sourceAlias(String sql, int sourceEnd) {
        Matcher matcher = SOURCE_ALIAS.matcher(sql.substring(sourceEnd));
        if (!matcher.find()) return null;
        String alias = normalize(matcher.group(1));
        return SOURCE_ALIAS_KEYWORDS.contains(alias.toUpperCase(Locale.ROOT)) ? null : alias;
    }

    private static boolean isAliasQualifiedColumn(String source, Set<String> aliases) {
        int separator = source.indexOf('.');
        return separator > 0 && aliases.contains(source.substring(0, separator));
    }

    private static String maskStringLiterals(String sql) {
        StringBuilder masked = new StringBuilder(sql);
        boolean inString = false;
        for (int i = 0; i < sql.length(); i++) {
            char current = sql.charAt(i);
            if (inString) {
                if (current == '\\' && i + 1 < sql.length()) {
                    masked.setCharAt(i, ' ');
                    masked.setCharAt(++i, ' ');
                } else if (current == '\'' && i + 1 < sql.length() && sql.charAt(i + 1) == '\'') {
                    masked.setCharAt(i, ' ');
                    masked.setCharAt(++i, ' ');
                } else {
                    if (current == '\'') inString = false;
                    masked.setCharAt(i, ' ');
                }
            } else if (current == '\'') {
                inString = true;
                masked.setCharAt(i, ' ');
            }
        }
        return masked.toString();
    }

    private static String normalize(String identifier) {
        List<String> parts = splitQualifiedIdentifier(identifier.trim());
        List<String> normalized = new ArrayList<>(parts.size());
        for (String part : parts) {
            String item = part.trim();
            if (item.length() >= 2 && ((item.startsWith("`") && item.endsWith("`")) || (item.startsWith("\"") && item.endsWith("\"")))) {
                char quote = item.charAt(0);
                item = item.substring(1, item.length() - 1).replace("" + quote + quote, "" + quote);
            } else {
                item = item.toLowerCase(Locale.ROOT);
            }
            normalized.add(item);
        }
        return String.join(".", normalized);
    }

    private static List<String> splitQualifiedIdentifier(String identifier) {
        List<String> parts = new ArrayList<>();
        StringBuilder part = new StringBuilder();
        char quote = '\0';
        for (int i = 0; i < identifier.length(); i++) {
            char current = identifier.charAt(i);
            if (quote != '\0') {
                part.append(current);
                if (current == quote) {
                    if (i + 1 < identifier.length() && identifier.charAt(i + 1) == quote) {
                        part.append(identifier.charAt(++i));
                    } else {
                        quote = '\0';
                    }
                }
            } else if (current == '`' || current == '"') {
                quote = current;
                part.append(current);
            } else if (current == '.') {
                parts.add(part.toString().trim());
                part.setLength(0);
            } else {
                part.append(current);
            }
        }
        parts.add(part.toString().trim());
        return parts;
    }

    public record Edge(String sourceTable, String targetTable, int statementIndex) { }
}
