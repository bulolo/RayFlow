package com.rayflow.server.service;

import com.rayflow.common.exception.BusinessException;
import com.rayflow.common.result.ResultCode;
import com.rayflow.server.config.properties.RayflowCoreProperties;
import com.rayflow.server.security.SecretCipher;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.stereotype.Service;
import org.springframework.util.StringUtils;

import java.time.Instant;
import java.time.Duration;
import java.util.List;

@Service
public class EditionService {

    public static final String COMMUNITY = "community";
    public static final String ENTERPRISE = "enterprise";

    private final RayflowCoreProperties coreProperties;
    private final InstallationIdentityService installationIdentityService;
    private final PulseAgentClient pulseAgentClient;
    private final JdbcTemplate jdbcTemplate;
    private final SecretCipher secretCipher;
    private volatile LicenseInfo cachedLicenseInfo;
    private volatile Instant cacheExpiresAt = Instant.EPOCH;

    @Autowired
    public EditionService(
            RayflowCoreProperties coreProperties,
            InstallationIdentityService installationIdentityService,
            PulseAgentClient pulseAgentClient,
            JdbcTemplate jdbcTemplate,
            SecretCipher secretCipher) {
        this.coreProperties = coreProperties;
        this.installationIdentityService = installationIdentityService;
        this.pulseAgentClient = pulseAgentClient;
        this.jdbcTemplate = jdbcTemplate;
        this.secretCipher = secretCipher;
    }

    public String edition() {
        return licenseInfo() != null ? ENTERPRISE : COMMUNITY;
    }

    public boolean isEnterprise() {
        return ENTERPRISE.equals(edition());
    }

    public boolean isLicensed() {
        return licenseInfo() != null;
    }

    public boolean hasFeature(String feature) {
        LicenseInfo licenseInfo = licenseInfo();
        return licenseInfo != null && licenseInfo.features().contains(feature);
    }

    public LicenseInfo licenseInfo() {
        Instant now = Instant.now();
        LicenseInfo cached = cachedLicenseInfo;
        if (cached != null && cacheExpiresAt.isAfter(now)) {
            return cached;
        }
        String licenseKey = storedLicenseKey();
        if (!StringUtils.hasText(licenseKey)) {
            cachedLicenseInfo = null;
            cacheExpiresAt = Instant.EPOCH;
            return null;
        }
        LicenseInfo licenseInfo = evaluateLicenseKey(licenseKey, now);
        if (licenseInfo == null) {
            cachedLicenseInfo = licenseInfo;
            cacheExpiresAt = Instant.EPOCH;
            return null;
        }
        cachedLicenseInfo = licenseInfo;
        cacheExpiresAt = now.plusSeconds(30);
        return licenseInfo;
    }

    public void requireFeature(String feature) {
        if (!hasFeature(feature)) {
            throw new BusinessException(ResultCode.FORBIDDEN.getCode(), "当前版本未启用企业功能: " + feature);
        }
    }

    public synchronized void saveLicenseKey(String licenseKey, Long updatedBy) {
        String value = licenseKey == null ? "" : licenseKey.trim();
        if (!StringUtils.hasText(value)) {
            throw new IllegalArgumentException("许可证内容不能为空");
        }
        // Validate before replacing an existing license, so a bad upload cannot
        // discard a working key or accidentally fall back to an old env value.
        if (evaluateLicenseKey(value, Instant.now()) == null) {
            throw new IllegalArgumentException("许可证校验失败，请确认文件来自 Pulse 且产品公钥配置正确");
        }
        String encrypted = secretCipher.encrypt(value);
        jdbcTemplate.update("INSERT INTO rf_platform_license (id, encrypted_license_key, updated_by) VALUES (1, ?, ?) "
                + "ON CONFLICT (id) DO UPDATE SET encrypted_license_key = EXCLUDED.encrypted_license_key, updated_by = EXCLUDED.updated_by, updated_at = CURRENT_TIMESTAMP",
                encrypted, updatedBy);
        invalidateCache();
    }

    public synchronized void clearLicenseKey() {
        jdbcTemplate.update("INSERT INTO rf_platform_license (id, encrypted_license_key) VALUES (1, NULL) "
                + "ON CONFLICT (id) DO UPDATE SET encrypted_license_key = NULL, updated_at = CURRENT_TIMESTAMP");
        invalidateCache();
    }

    private String storedLicenseKey() {
        try {
            return jdbcTemplate.query("SELECT encrypted_license_key FROM rf_platform_license WHERE id = 1",
                    rs -> rs.next() ? decryptOrEmpty(rs.getString(1)) : coreProperties.licenseKey());
        } catch (Exception ignored) {
            // Migration may not have run yet; preserve environment-variable compatibility.
        }
        return coreProperties.licenseKey();
    }

    private String decryptOrEmpty(String encrypted) {
        return StringUtils.hasText(encrypted) ? secretCipher.decrypt(encrypted) : "";
    }

    private LicenseInfo evaluateLicenseKey(String licenseKey, Instant now) {
        try {
            PulseAgentClient.LicenseSnapshot snapshot = pulseAgentClient.evaluate(
                    "rayflow", ENTERPRISE, licenseKey,
                    installationIdentityService.getInstallationId(), Duration.ofSeconds(10));
            if (!Boolean.TRUE.equals(snapshot.isLicensed())) return null;
            if (StringUtils.hasText(snapshot.expiresAt())
                    && !Instant.parse(snapshot.expiresAt()).isAfter(now)) return null;
            return new LicenseInfo(snapshot.customer(),
                    snapshot.featureKeys() == null ? List.of() : snapshot.featureKeys(), snapshot.expiresAt());
        } catch (Exception ex) {
            return null;
        }
    }

    private void invalidateCache() {
        cachedLicenseInfo = null;
        cacheExpiresAt = Instant.EPOCH;
    }

    public record LicenseInfo(String customer, List<String> features, String expiresAt) {
    }
}
