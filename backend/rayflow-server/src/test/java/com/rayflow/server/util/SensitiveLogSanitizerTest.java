package com.rayflow.server.util;

import org.junit.jupiter.api.Test;

import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertTrue;

class SensitiveLogSanitizerTest {

    @Test
    void masksSqlAndJsonSecrets() {
        String input = "{\"password\":\"db-pass\",\"sql\":\"'s3.access-key' = 'access-1', 's3.secret-key' = 'secret-1'\"}";

        String result = SensitiveLogSanitizer.sanitize(input);

        assertFalse(result.contains("db-pass"));
        assertFalse(result.contains("access-1"));
        assertFalse(result.contains("secret-1"));
        assertTrue(result.contains("******"));
    }

    @Test
    void masksCommandArgumentSecrets() {
        String result = SensitiveLogSanitizer.sanitize("--api-key abc123 --preview-callback-token-base64 token123");

        assertFalse(result.contains("abc123"));
        assertFalse(result.contains("token123"));
    }
}
