package com.rayflow.server.service.lineage;

import com.rayflow.server.service.submit.FlinkSqlStatementInspector;

import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Set;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

/** Extracts persisted table-level edges from SQL job definitions at save time. */
public final class FlinkSqlLineageExtractor {
    private static final String IDENTIFIER = "(?:`(?:``|[^`])+`|\\\"(?:\\\"\\\"|[^\\\"])+\\\"|[\\p{L}_][\\p{L}\\p{N}_$-]*)";
    private static final String TABLE = IDENTIFIER + "(?:\\s*\\.\\s*" + IDENTIFIER + "){0,2}";
    private static final String DATABASE_REFERENCE = IDENTIFIER + "(?:\\s*\\.\\s*" + IDENTIFIER + ")?";
    private static final Pattern TARGET = Pattern.compile("(?is)\\bINSERT\\s+(?:(?:OVERWRITE\\s+INTO)|(?:INTO)|(?:OVERWRITE))\\s+(?:TABLE\\s+)?(" + TABLE + ")");
    private static final Pattern CREATE_TABLE_TARGET = Pattern.compile("(?is)\\bCREATE\\s+(?:OR\\s+REPLACE\\s+)?(?:TEMPORARY\\s+)?TABLE\\s+(?:IF\\s+NOT\\s+EXISTS\\s+)?(" + TABLE + ")");
    private static final Pattern CREATE_TEMPORARY_VIEW = Pattern.compile(
            "(?is)^\\s*CREATE\\s+TEMPORARY\\s+VIEW\\s+(IF\\s+NOT\\s+EXISTS\\s+)?(" + TABLE
                    + ")(?:\\s*\\([^)]*\\))?\\s+AS\\s+");
    private static final Pattern DROP_TEMPORARY_VIEW = Pattern.compile(
            "(?is)^\\s*DROP\\s+TEMPORARY\\s+VIEW\\s+(?:IF\\s+EXISTS\\s+)?(" + TABLE + ")\\s*;?\\s*$");
    private static final Pattern CREATE_CATALOG_TARGET = Pattern.compile("(?is)\\bCREATE\\s+(?:CATALOG|TEMPORARY\\s+CATALOG)\\s+(?:IF\\s+NOT\\s+EXISTS\\s+)?(" + IDENTIFIER + ")");
    private static final Pattern PAIMON_CATALOG_VARIABLE = Pattern.compile("\\$\\{([\\p{L}\\p{N}_$-]*paimon[\\p{L}\\p{N}_$-]*-catalog)}", Pattern.CASE_INSENSITIVE);
    private static final Pattern CONNECTOR_OPTION = Pattern.compile("(?is)['\"](?:connector|type)['\"]\\s*=\\s*['\"]([^'\"]+)['\"]");
    private static final Pattern CONNECTOR_NAME = Pattern.compile("(?is)['\"]connector['\"]\\s*=\\s*['\"]([^'\"]+)['\"]");
    private static final Pattern CATALOG_DEFAULT_DATABASE = Pattern.compile("(?is)['\"]default-database['\"]\\s*=\\s*['\"]([^'\"]+)['\"]");
    private static final Pattern JDBC_URL = Pattern.compile("(?is)['\"]url['\"]\\s*=\\s*['\"]jdbc:([^:/;]+)");
    private static final Pattern USE_CATALOG = Pattern.compile("(?is)^\\s*USE\\s+CATALOG\\s+(" + IDENTIFIER + ")\\s*;?\\s*$");
    private static final Pattern USE_DATABASE = Pattern.compile("(?is)^\\s*USE\\s+(" + DATABASE_REFERENCE + ")\\s*;?\\s*$");
    private static final Pattern CTAS_QUERY = Pattern.compile("(?is)\\bAS\\s+(?=(?:SELECT|WITH|VALUES)\\b)");
    private static final Pattern SOURCE = Pattern.compile("(?is)\\b(?:FROM|JOIN)\\s+(" + TABLE + ")");
    private static final Pattern INLINE_VALUES = Pattern.compile("(?is)\\bVALUES\\b");
    private static final Pattern SOURCE_CLAUSE = Pattern.compile("(?is)\\b(?:FROM|JOIN)\\b");
    private static final Pattern QUERY = Pattern.compile("(?is)\\b(?:SELECT|WITH)\\b");
    private static final Pattern SOURCE_ALIAS = Pattern.compile("(?is)^\\s+(?:AS\\s+)?(" + IDENTIFIER + ")(?![\\p{L}\\p{N}_$])");
    private static final Pattern CTE = Pattern.compile("(?is)(?:\\bWITH\\s+(?:RECURSIVE\\s+)?|,\\s*)(" + IDENTIFIER + ")(?:\\s*\\([^)]*\\))?\\s+AS\\s*\\(");
    private static final Set<String> SOURCE_ALIAS_KEYWORDS = Set.of(
            "ON", "WHERE", "GROUP", "ORDER", "HAVING", "JOIN", "LEFT", "RIGHT", "FULL", "INNER",
            "CROSS", "UNION", "LATERAL", "TABLESAMPLE", "PARTITION", "FETCH", "LIMIT", "QUALIFY");
    private static final Set<String> EPHEMERAL_CONNECTORS = Set.of("datagen", "blackhole", "values", "print");

    private FlinkSqlLineageExtractor() { }

    public static List<Edge> extract(String sql) {
        List<String> statements = FlinkSqlStatementInspector.splitStatements(expandPaimonCatalogVariables(sql));
        List<Edge> edges = new ArrayList<>();
        String currentCatalog = "default_catalog";
        String currentDatabase = "default_database";
        Map<String, String> sourceTypesByTable = new LinkedHashMap<>();
        Map<String, String> sourceTypesByCatalog = new LinkedHashMap<>();
        Map<String, String> defaultDatabasesByCatalog = new LinkedHashMap<>();
        Map<String, Set<String>> temporaryViewSources = new LinkedHashMap<>();
        Set<String> ephemeralTables = new LinkedHashSet<>();
        for (int i = 0; i < statements.size(); i++) {
            String statement = statements.get(i);
            String visibleSql = maskTrimFromClauses(maskStringLiterals(statement));
            Matcher createCatalogMatcher = CREATE_CATALOG_TARGET.matcher(visibleSql);
            if (createCatalogMatcher.find()) {
                String connector = connectorType(statement);
                String catalog = normalize(createCatalogMatcher.group(1));
                if (connector != null) sourceTypesByCatalog.put(catalog, connector);
                Matcher defaultDatabaseMatcher = CATALOG_DEFAULT_DATABASE.matcher(statement);
                String defaultDatabase = defaultDatabaseMatcher.find()
                        ? defaultDatabaseMatcher.group(1).trim()
                        : "Paimon".equals(connector) ? "default" : "default_database";
                defaultDatabasesByCatalog.put(catalog, normalize(defaultDatabase));
            }
            Matcher useCatalogMatcher = USE_CATALOG.matcher(visibleSql);
            if (useCatalogMatcher.matches()) {
                currentCatalog = normalize(useCatalogMatcher.group(1));
                currentDatabase = defaultDatabasesByCatalog.getOrDefault(
                        currentCatalog, "default_catalog".equals(currentCatalog) ? "default_database" : "default");
                continue;
            }
            Matcher useDatabaseMatcher = USE_DATABASE.matcher(visibleSql);
            if (useDatabaseMatcher.matches()) {
                List<String> namespace = splitQualifiedIdentifier(useDatabaseMatcher.group(1));
                if (namespace.size() == 2) {
                    currentCatalog = normalize(namespace.get(0));
                    currentDatabase = normalize(namespace.get(1));
                } else {
                    currentDatabase = normalize(namespace.get(0));
                }
                continue;
            }
            Matcher dropView = DROP_TEMPORARY_VIEW.matcher(visibleSql);
            if (dropView.matches()) {
                temporaryViewSources.remove(qualify(normalize(dropView.group(1)), currentCatalog, currentDatabase));
                continue;
            }
            Matcher createView = CREATE_TEMPORARY_VIEW.matcher(visibleSql);
            if (createView.find()) {
                String view = qualify(normalize(createView.group(2)), currentCatalog, currentDatabase);
                if (createView.group(1) == null || !temporaryViewSources.containsKey(view)) {
                    // Resolve unqualified names in the view's own catalog and database.
                    temporaryViewSources.put(view, resolveSources(visibleSql.substring(createView.end()),
                            currentCatalog, currentDatabase, temporaryViewSources));
                }
                continue;
            }
            Matcher targetMatcher = TARGET.matcher(visibleSql);
            if (!targetMatcher.find()) {
                Matcher createTableMatcher = CREATE_TABLE_TARGET.matcher(visibleSql);
                if (!createTableMatcher.find()) continue;
                String declaredTable = qualify(normalize(createTableMatcher.group(1)), currentCatalog, currentDatabase);
                if (isEphemeralConnector(statement)) ephemeralTables.add(declaredTable);
                String connector = connectorType(statement);
                if (connector != null) {
                    sourceTypesByTable.put(declaredTable, connector);
                }
                Matcher ctasMatcher = CTAS_QUERY.matcher(visibleSql);
                if (!ctasMatcher.find(createTableMatcher.end())) continue;
                targetMatcher = createTableMatcher;
            }
            String target = qualify(normalize(targetMatcher.group(1)), currentCatalog, currentDatabase);
            if (ephemeralTables.contains(target)) continue;
            for (String source : resolveSources(visibleSql, currentCatalog, currentDatabase, temporaryViewSources)) {
                if (ephemeralTables.contains(source) || source.equals(target)) continue;
                String sourceType = switch (source) {
                    case "values://inline" -> "VALUES";
                    case "unknown://source" -> "UNKNOWN";
                    case "literal://inline" -> "LITERAL";
                    default -> sourceTypesByTable.getOrDefault(source,
                            sourceTypesByCatalog.get(source.substring(0, source.indexOf('.'))));
                };
                Edge edge = new Edge(source, target, i + 1, sourceType);
                if (!edges.contains(edge)) edges.add(edge);
            }
        }
        return List.copyOf(edges);
    }

    private static Set<String> resolveSources(String visibleSql, String catalog, String database,
                                              Map<String, Set<String>> temporaryViewSources) {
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
        Set<String> resolved = new LinkedHashSet<>();
        for (String source : sources) {
            if (ctes.contains(source) || isAliasQualifiedColumn(source, aliases)) continue;
            String qualifiedSource = qualify(source, catalog, database);
            Set<String> viewSources = temporaryViewSources.get(qualifiedSource);
            if (viewSources == null) {
                resolved.add(qualifiedSource);
            } else {
                resolved.addAll(viewSources);
            }
        }
        if (sources.isEmpty()) {
            if (INLINE_VALUES.matcher(visibleSql).find()) {
                resolved.add("values://inline");
            } else if (SOURCE_CLAUSE.matcher(visibleSql).find()) {
                resolved.add("unknown://source");
            } else if (QUERY.matcher(visibleSql).find()) {
                resolved.add("literal://inline");
            }
        }
        return resolved;
    }

    private static String expandPaimonCatalogVariables(String sql) {
        if (sql == null || sql.isEmpty()) return sql;
        Matcher matcher = PAIMON_CATALOG_VARIABLE.matcher(sql);
        StringBuffer expanded = new StringBuffer();
        while (matcher.find()) {
            String variableName = matcher.group(1);
            String catalog = variableName.substring(0, variableName.length() - "-catalog".length());
            String quotedCatalog = "`" + catalog.replace("`", "``") + "`";
            String replacement = "CREATE CATALOG " + quotedCatalog + " WITH ('type' = 'paimon');\n"
                    + "USE CATALOG " + quotedCatalog + ";";
            matcher.appendReplacement(expanded, Matcher.quoteReplacement(replacement));
        }
        matcher.appendTail(expanded);
        return expanded.toString();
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

    /** TRIM uses FROM to separate its trim character from the value, not to name a source table. */
    private static String maskTrimFromClauses(String sql) {
        char[] masked = sql.toCharArray();
        List<Boolean> functionStack = new ArrayList<>();
        for (int i = 0; i < sql.length(); i++) {
            char current = sql.charAt(i);
            if (current == '`' || current == '"') {
                char quote = current;
                while (++i < sql.length()) {
                    if (sql.charAt(i) != quote) continue;
                    if (i + 1 < sql.length() && sql.charAt(i + 1) == quote) {
                        i++;
                        continue;
                    }
                    break;
                }
                continue;
            }
            if (current == '(') {
                int end = i - 1;
                while (end >= 0 && Character.isWhitespace(sql.charAt(end))) end--;
                int start = end;
                while (start >= 0 && (Character.isLetterOrDigit(sql.charAt(start)) || sql.charAt(start) == '_')) start--;
                functionStack.add("TRIM".equalsIgnoreCase(sql.substring(start + 1, end + 1)));
                continue;
            }
            if (current == ')') {
                if (!functionStack.isEmpty()) functionStack.remove(functionStack.size() - 1);
                continue;
            }
            if (functionStack.contains(Boolean.TRUE)
                    && (current == 'F' || current == 'f')
                    && sql.regionMatches(true, i, "FROM", 0, 4)
                    && (i == 0 || !isIdentifierPart(sql.charAt(i - 1)))
                    && (i + 4 == sql.length() || !isIdentifierPart(sql.charAt(i + 4)))) {
                for (int j = i; j < i + 4; j++) masked[j] = ' ';
                i += 3;
            }
        }
        return new String(masked);
    }

    private static boolean isIdentifierPart(char value) {
        return Character.isLetterOrDigit(value) || value == '_' || value == '$';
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

    private static String qualify(String identifier, String catalog, String database) {
        int parts = splitQualifiedIdentifier(identifier).size();
        if (parts >= 3) return identifier;
        if (parts == 2) return catalog + "." + identifier;
        return catalog + "." + database + "." + identifier;
    }

    private static String connectorType(String statement) {
        Matcher matcher = CONNECTOR_OPTION.matcher(statement);
        while (matcher.find()) {
            String sourceType = knownSourceType(matcher.group(1));
            if (sourceType != null) return sourceType;
        }
        Matcher jdbcUrlMatcher = JDBC_URL.matcher(statement);
        if (jdbcUrlMatcher.find()) {
            return knownSourceType(jdbcUrlMatcher.group(1));
        }
        return null;
    }

    private static boolean isEphemeralConnector(String statement) {
        Matcher matcher = CONNECTOR_NAME.matcher(statement);
        return matcher.find() && EPHEMERAL_CONNECTORS.contains(matcher.group(1).trim().toLowerCase(Locale.ROOT));
    }

    private static String knownSourceType(String value) {
        String normalized = value.trim().toLowerCase(Locale.ROOT).replace('_', '-');
        if (normalized.contains("sqlserver") || normalized.contains("sql-server") || normalized.contains("mssql")) return "SQL Server";
        if (normalized.contains("mongodb") || normalized.contains("mongo")) return "MongoDB";
        if (normalized.contains("mysql")) return "MySQL";
        if (normalized.contains("postgres")) return "PostgreSQL";
        if (normalized.contains("oracle")) return "Oracle";
        if (normalized.contains("kafka")) return "Kafka";
        if (normalized.contains("paimon")) return "Paimon";
        return null;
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

    public record Edge(String sourceTable, String targetTable, int statementIndex, String sourceType) {
        public Edge(String sourceTable, String targetTable, int statementIndex) {
            this(sourceTable, targetTable, statementIndex, null);
        }
    }
}
