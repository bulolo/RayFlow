package com.rayflow.server.util;

import java.util.regex.Matcher;
import java.util.regex.Pattern;

public final class SensitiveLogSanitizer {

    private static final String MASK = "******";
    private static final Pattern QUOTED_SECRET = Pattern.compile(
            "(?i)(['\\\"](?:s3\\.|fs\\.s3a\\.)?(?:access[-._]?key|secret[-._]?key|password|passwd|token|api[-._]?key)['\\\"]\\s*(?:=|:)\\s*['\\\"])([^'\\\"]*)(['\\\"])"
    );
    private static final Pattern ARG_SECRET = Pattern.compile(
            "(?i)((?:--)?(?:[a-z0-9]+[-._])*(?:access[-._]?key|secret[-._]?key|password|passwd|token|api[-._]?key)(?:[-._][a-z0-9]+)*\\s*[=:]?\\s+)([^\\s,;}]+)"
    );

    private SensitiveLogSanitizer() {}

    public static String sanitize(String value) {
        if (value == null || value.isBlank()) return value;
        String quoted = replaceSecret(QUOTED_SECRET, value);
        return replaceSecret(ARG_SECRET, quoted);
    }

    private static String replaceSecret(Pattern pattern, String value) {
        Matcher matcher = pattern.matcher(value);
        StringBuffer result = new StringBuffer();
        while (matcher.find()) {
            String suffix = matcher.groupCount() >= 3 ? matcher.group(3) : "";
            matcher.appendReplacement(result, Matcher.quoteReplacement(matcher.group(1) + MASK + suffix));
        }
        matcher.appendTail(result);
        return result.toString();
    }
}
