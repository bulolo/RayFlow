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
    private static final Pattern TARGET = Pattern.compile("(?is)\\bINSERT\\s+(?:OVERWRITE\\s+)?INTO\\s+(?:TABLE\\s+)?(" + TABLE + ")");
    private static final Pattern CREATE_AS_TARGET = Pattern.compile("(?is)\\bCREATE\\s+(?:TEMPORARY\\s+)?TABLE\\s+(?:IF\\s+NOT\\s+EXISTS\\s+)?(" + TABLE + ")\\s+AS\\b");
    private static final Pattern SOURCE = Pattern.compile("(?is)\\b(?:FROM|JOIN)\\s+(" + TABLE + ")");
    private static final Pattern CTE = Pattern.compile("(?is)(?:\\bWITH\\s+|,\\s*)(" + IDENTIFIER + ")\\s+AS\\s*\\(");

    private FlinkSqlLineageExtractor() { }

    public static List<Edge> extract(String sql) {
        List<String> statements = FlinkSqlStatementInspector.splitStatements(sql);
        List<Edge> edges = new ArrayList<>();
        for (int i = 0; i < statements.size(); i++) {
            String statement = statements.get(i);
            String visibleSql = maskStringLiterals(statement);
            Matcher targetMatcher = TARGET.matcher(visibleSql);
            if (!targetMatcher.find()) {
                targetMatcher = CREATE_AS_TARGET.matcher(visibleSql);
                if (!targetMatcher.find()) continue;
            }
            String target = normalize(targetMatcher.group(1));
            Set<String> ctes = new LinkedHashSet<>();
            Matcher cteMatcher = CTE.matcher(visibleSql);
            while (cteMatcher.find()) ctes.add(normalize(cteMatcher.group(1)).toLowerCase(Locale.ROOT));
            Matcher sourceMatcher = SOURCE.matcher(visibleSql);
            while (sourceMatcher.find()) {
                String source = normalize(sourceMatcher.group(1));
                if (!ctes.contains(source.toLowerCase(Locale.ROOT)) && !source.equalsIgnoreCase(target)) {
                    Edge edge = new Edge(source, target, i + 1);
                    if (!edges.contains(edge)) edges.add(edge);
                }
            }
        }
        return List.copyOf(edges);
    }

    private static String maskStringLiterals(String sql) {
        StringBuilder masked = new StringBuilder(sql);
        boolean inString = false;
        for (int i = 0; i < sql.length(); i++) {
            char current = sql.charAt(i);
            if (inString) {
                if (current == '\'' && i + 1 < sql.length() && sql.charAt(i + 1) == '\'') {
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
        String[] parts = identifier.trim().split("\\s*\\.\\s*");
        List<String> normalized = new ArrayList<>(parts.length);
        for (String part : parts) {
            String item = part.trim();
            if (item.length() >= 2 && ((item.startsWith("`") && item.endsWith("`")) || (item.startsWith("\"") && item.endsWith("\"")))) {
                char quote = item.charAt(0);
                item = item.substring(1, item.length() - 1).replace("" + quote + quote, "" + quote);
            }
            normalized.add(item);
        }
        return String.join(".", normalized);
    }

    public record Edge(String sourceTable, String targetTable, int statementIndex) { }
}
