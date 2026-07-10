package com.rayflow.server.model.vo;

import org.springframework.util.StringUtils;

import java.util.Locale;
import java.util.Set;

/**
 * Common query sorting contract.
 */
public final class SortRequestParams {

    private static final String ASC = "asc";
    private static final String DESC = "desc";

    private final String sortBy;
    private final String sortOrder;

    private SortRequestParams(String sortBy, String sortOrder) {
        this.sortBy = sortBy;
        this.sortOrder = sortOrder;
    }

    public static SortRequestParams of(
            String sortBy,
            String sortOrder,
            String defaultSortBy,
            Set<String> allowedSortFields) {
        String normalizedDefault = normalizeField(defaultSortBy);
        String normalizedSortBy = normalizeField(sortBy);
        String effectiveSortBy = allowedSortFields.contains(normalizedSortBy)
                ? normalizedSortBy
                : normalizedDefault;
        String effectiveSortOrder = ASC.equalsIgnoreCase(sortOrder) ? ASC : DESC;
        return new SortRequestParams(effectiveSortBy, effectiveSortOrder);
    }

    public String sortBy() {
        return sortBy;
    }

    public String sortOrder() {
        return sortOrder;
    }

    public boolean isAscending() {
        return ASC.equals(sortOrder);
    }

    public boolean isSortBy(String field) {
        return sortBy.equals(normalizeField(field));
    }

    private static String normalizeField(String value) {
        if (!StringUtils.hasText(value)) {
            return "";
        }
        return value.trim().toLowerCase(Locale.ROOT);
    }
}
