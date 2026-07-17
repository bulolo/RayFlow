package com.rayflow.server.service;

import com.rayflow.common.exception.BusinessException;
import com.rayflow.common.result.ResultCode;
import com.rayflow.server.config.properties.RayflowCoreProperties;
import io.jsonwebtoken.Claims;
import io.jsonwebtoken.Jwts;
import org.springframework.stereotype.Service;
import org.springframework.util.StringUtils;

import java.nio.charset.StandardCharsets;
import java.security.KeyFactory;
import java.security.PublicKey;
import java.security.interfaces.RSAPublicKey;
import java.security.spec.X509EncodedKeySpec;
import java.time.Instant;
import java.util.Base64;
import java.util.Date;
import java.util.List;
import java.util.Locale;
import java.util.Set;

@Service
public class EditionService {

    public static final String COMMUNITY = "community";
    public static final String ENTERPRISE = "enterprise";

    private static final Set<String> SUPPORTED_EDITIONS = Set.of(COMMUNITY, ENTERPRISE);
    private static final String LICENSE_PUBLIC_KEY_RESOURCE = "/ee/license-public.pem";

    private final RayflowCoreProperties coreProperties;

    public EditionService(RayflowCoreProperties coreProperties) {
        this.coreProperties = coreProperties;
    }

    public String edition() {
        String configured = normalize(coreProperties.edition());
        return SUPPORTED_EDITIONS.contains(configured) ? configured : COMMUNITY;
    }

    public boolean isEnterprise() {
        return ENTERPRISE.equals(edition());
    }

    public boolean isLicensed() {
        return isEnterprise() && licenseInfo() != null;
    }

    public boolean hasFeature(String feature) {
        LicenseInfo licenseInfo = licenseInfo();
        return licenseInfo != null && licenseInfo.features().contains(feature);
    }

    public LicenseInfo licenseInfo() {
        if (!isEnterprise() || !StringUtils.hasText(coreProperties.licenseKey())) {
            return null;
        }
        try {
            PublicKey verificationKey = loadLicensePublicKey();
            Claims claims = Jwts.parser()
                    .verifyWith((RSAPublicKey) verificationKey)
                    .build()
                    .parseSignedClaims(coreProperties.licenseKey())
                    .getPayload();
            if (!ENTERPRISE.equals(normalize(claims.get("edition", String.class)))) {
                return null;
            }
            Date expiration = claims.getExpiration();
            if (expiration == null || !expiration.toInstant().isAfter(Instant.now())) {
                return null;
            }
            List<String> features = parseFeatures(claims.get("features"));
            return new LicenseInfo(
                    claims.get("customer", String.class),
                    features,
                    expiration.toInstant().toString());
        } catch (RuntimeException ex) {
            return null;
        }
    }

    private static List<String> parseFeatures(Object featuresClaim) {
        if (!(featuresClaim instanceof List<?> featuresNode)) {
            return List.of();
        }
        return featuresNode.stream()
                .filter(String.class::isInstance)
                .map(String.class::cast)
                .filter(StringUtils::hasText)
                .toList();
    }

    private static PublicKey loadLicensePublicKey() {
        try (var input = EditionService.class.getResourceAsStream(LICENSE_PUBLIC_KEY_RESOURCE)) {
            if (input == null) {
                throw new IllegalStateException("License public key resource not found");
            }
            return parsePublicKey(new String(input.readAllBytes(), StandardCharsets.UTF_8));
        } catch (Exception ex) {
            throw new IllegalStateException("Unable to load license public key", ex);
        }
    }

    private static PublicKey parsePublicKey(String pem) {
        try {
            String encoded = pem
                    .replace("-----BEGIN PUBLIC KEY-----", "")
                    .replace("-----END PUBLIC KEY-----", "")
                    .replaceAll("\\s", "");
            byte[] keyBytes = Base64.getDecoder().decode(encoded);
            PublicKey publicKey = KeyFactory.getInstance("RSA")
                    .generatePublic(new X509EncodedKeySpec(keyBytes));
            if (!(publicKey instanceof RSAPublicKey)) {
                throw new IllegalStateException("License public key is not RSA");
            }
            return publicKey;
        } catch (Exception ex) {
            throw new IllegalStateException("Unable to parse license public key", ex);
        }
    }

    public void requireFeature(String feature) {
        if (!hasFeature(feature)) {
            throw new BusinessException(ResultCode.FORBIDDEN.getCode(), "当前版本未启用企业功能: " + feature);
        }
    }

    private static String normalize(String edition) {
        if (!StringUtils.hasText(edition)) {
            return COMMUNITY;
        }
        return edition.trim().toLowerCase(Locale.ROOT);
    }

    public record LicenseInfo(String customer, List<String> features, String expiresAt) {
    }
}
