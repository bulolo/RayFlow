package com.rayflow.server.service;

import com.rayflow.common.exception.BusinessException;
import com.rayflow.server.config.properties.RayflowCoreProperties;
import io.jsonwebtoken.Jwts;
import io.jsonwebtoken.SignatureAlgorithm;
import org.junit.jupiter.api.Test;

import java.nio.file.Files;
import java.nio.file.Path;
import java.security.KeyFactory;
import java.security.PrivateKey;
import java.security.spec.PKCS8EncodedKeySpec;
import java.time.Instant;
import java.util.Base64;
import java.util.Date;
import java.util.List;
import java.util.Map;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;

class EditionServiceTest {

    private static final PrivateKey LICENSE_PRIVATE_KEY = loadPrivateKey();

    @Test
    void defaultsInvalidEditionToCommunity() {
        EditionService service = new EditionService(new RayflowCoreProperties("UTC", "unknown", enterpriseToken()));

        assertEquals(EditionService.COMMUNITY, service.edition());
        assertFalse(service.isLicensed());
    }

    @Test
    void enterpriseRequiresLicenseKey() {
        EditionService service = new EditionService(new RayflowCoreProperties("UTC", "enterprise", ""));

        assertTrue(service.isEnterprise());
        assertFalse(service.isLicensed());
        assertThrows(BusinessException.class, () -> service.requireFeature("platform_branding"));
    }

    @Test
    void enterpriseWithLicenseKeyAllowsFeatureCheck() {
        EditionService service = new EditionService(new RayflowCoreProperties("UTC", "enterprise", enterpriseToken()));

        assertTrue(service.isLicensed());
        assertTrue(service.hasFeature("platform_branding"));
        assertEquals("RayFlow Test", service.licenseInfo().customer());
        assertEquals(List.of("platform_branding", "advanced_scheduler"), service.licenseInfo().features());
    }

    @Test
    void expiredLicenseIsNotLicensed() {
        String expiredToken = token(Map.of(
                "edition", "enterprise",
                "customer", "RayFlow Test",
                "features", List.of("platform_branding"),
                "exp", Instant.now().minusSeconds(60).getEpochSecond()));
        EditionService service = new EditionService(new RayflowCoreProperties("UTC", "enterprise", expiredToken));

        assertFalse(service.isLicensed());
    }

    @Test
    void tamperedTokenIsNotLicensed() {
        String token = enterpriseToken();
        String tampered = token.substring(0, token.length() - 2) + "xx";
        EditionService service = new EditionService(new RayflowCoreProperties("UTC", "enterprise", tampered));

        assertFalse(service.isLicensed());
    }

    private static String enterpriseToken() {
        return token(Map.of(
                "edition", "enterprise",
                "customer", "RayFlow Test",
                "features", List.of("platform_branding", "advanced_scheduler"),
                "exp", Instant.now().plusSeconds(3600).getEpochSecond()));
    }

    private static String token(Map<String, Object> payload) {
        Instant expiration = Instant.ofEpochSecond(((Number) payload.get("exp")).longValue());
        return Jwts.builder()
                .claims(payload)
                .expiration(Date.from(expiration))
                .signWith(LICENSE_PRIVATE_KEY, SignatureAlgorithm.RS256)
                .compact();
    }

    private static PrivateKey loadPrivateKey() {
        Path path = Path.of("ee/license-private.pem");
        if (!Files.isRegularFile(path)) {
            path = Path.of("../ee/license-private.pem");
        }
        if (!Files.isRegularFile(path)) {
            path = Path.of("../../ee/license-private.pem");
        }
        try {
            String pem = Files.readString(path)
                    .replace("-----BEGIN PRIVATE KEY-----", "")
                    .replace("-----END PRIVATE KEY-----", "")
                    .replaceAll("\\s", "");
            byte[] keyBytes = Base64.getDecoder().decode(pem);
            return KeyFactory.getInstance("RSA").generatePrivate(new PKCS8EncodedKeySpec(keyBytes));
        } catch (Exception ex) {
            throw new IllegalStateException("Unable to load test license private key from " + path, ex);
        }
    }
}
