package com.rayflow.server.service;

import org.springframework.util.StringUtils;

final class ArtifactPath {
    private ArtifactPath() {
    }

    static String sanitizeSegment(String value) {
        if (!StringUtils.hasText(value)) {
            return "unknown";
        }
        return value.trim().replaceAll("[^A-Za-z0-9._-]", "-");
    }
}
