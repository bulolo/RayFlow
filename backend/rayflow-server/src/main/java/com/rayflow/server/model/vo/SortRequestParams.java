package com.rayflow.server.model.vo;

import org.springframework.util.StringUtils;

import java.util.LinkedHashMap;
import java.util.Locale;
import java.util.Map;
import java.util.Set;

/**
 * Common query sorting contract.
 */
public final class SortRequestParams {

    private static final String ASC = "asc";
    private static final String DESC = "desc";

    private final String sort;
    private final String order;

    private SortRequestParams(String sort, String order) {
        this.sort = sort;
        this.order = order;
    }

    public static SortRequestParams of(
            String sort,
            String order,
            String defaultSort,
            Set<String> allowedSortFields) {
        String normalizedDefault = normalizeField(defaultSort);
        String normalizedSort = normalizeField(sort);
        Map<String, String> allowedFields = new LinkedHashMap<>();
        for (String field : allowedSortFields) {
            allowedFields.put(normalizeField(field), field);
        }
        String effectiveSort = allowedFields.getOrDefault(
                normalizedSort,
                allowedFields.getOrDefault(normalizedDefault, defaultSort)
        );
        String effectiveOrder = ASC.equalsIgnoreCase(order) ? ASC : DESC;
        return new SortRequestParams(effectiveSort, effectiveOrder);
    }

    public String sort() {
        return sort;
    }

    public String order() {
        return order;
    }

    public boolean isAscending() {
        return ASC.equals(order);
    }

    public boolean isSort(String field) {
        return normalizeField(sort).equals(normalizeField(field));
    }

    private static String normalizeField(String value) {
        if (!StringUtils.hasText(value)) {
            return "";
        }
        return value.trim().toLowerCase(Locale.ROOT);
    }
}
