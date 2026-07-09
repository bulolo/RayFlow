package com.rayflow.server.service;

import org.springframework.stereotype.Component;

import java.security.SecureRandom;
import java.util.Base64;

@Component
public class PreviewCallbackTokenProvider {

    private static final SecureRandom RANDOM = new SecureRandom();

    private final String token;

    public PreviewCallbackTokenProvider() {
        byte[] bytes = new byte[32];
        RANDOM.nextBytes(bytes);
        this.token = Base64.getUrlEncoder().withoutPadding().encodeToString(bytes);
    }

    public String token() {
        return token;
    }
}
