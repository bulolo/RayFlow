package com.rayflow.server.util;

import jakarta.servlet.http.HttpServletRequest;
import org.springframework.web.servlet.HandlerMapping;

import java.util.regex.Pattern;

/** Shared interpretation of MVC resource routes and resource actions. */
public final class ApiRoutePath {
    private static final Pattern ACTION_SUFFIX = Pattern.compile(":([a-z][a-z0-9]*(?:-[a-z0-9]+)*)$");

    private ApiRoutePath() {
    }

    public static String requestPath(HttpServletRequest request) {
        String path = request.getRequestURI();
        String contextPath = request.getContextPath();
        return contextPath != null && path.startsWith(contextPath) ? path.substring(contextPath.length()) : path;
    }

    public static String routePattern(HttpServletRequest request) {
        Object pattern = request.getAttribute(HandlerMapping.BEST_MATCHING_PATTERN_ATTRIBUTE);
        return pattern instanceof String value ? value : requestPath(request);
    }

    public static String resourceSegment(String segment) {
        return ACTION_SUFFIX.matcher(segment).replaceFirst("");
    }

    public static String action(String route) {
        var suffix = ACTION_SUFFIX.matcher(route);
        return suffix.find() ? suffix.group(1) : "";
    }
}
