package com.rayflow.server.security;

import jakarta.servlet.FilterChain;
import jakarta.servlet.ServletException;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import org.springframework.web.filter.OncePerRequestFilter;
import org.springframework.web.util.ContentCachingRequestWrapper;

import java.io.IOException;
import java.util.Set;
import java.util.Locale;

public class AuditLogRequestFilter extends OncePerRequestFilter {
    public static final int MAX_CACHED_BODY_BYTES = 16 * 1024;
    public static final String CACHED_REQUEST_ATTRIBUTE = AuditLogRequestFilter.class.getName() + ".cachedRequest";
    private static final Set<String> MUTATING_METHODS = Set.of("POST", "PUT", "PATCH", "DELETE");

    @Override
    protected boolean shouldNotFilter(HttpServletRequest request) {
        String path = request.getRequestURI();
        String apiPrefix = request.getContextPath() + "/api/";
        return !path.startsWith(apiPrefix)
                || path.startsWith(apiPrefix + "platform/")
                || path.equals(apiPrefix + "auth/login")
                || !MUTATING_METHODS.contains(request.getMethod().toUpperCase(Locale.ROOT));
    }

    @Override
    protected void doFilterInternal(HttpServletRequest request, HttpServletResponse response, FilterChain filterChain)
            throws ServletException, IOException {
        ContentCachingRequestWrapper wrapped = new ContentCachingRequestWrapper(request, MAX_CACHED_BODY_BYTES);
        wrapped.setAttribute(CACHED_REQUEST_ATTRIBUTE, wrapped);
        filterChain.doFilter(wrapped, response);
    }
}
