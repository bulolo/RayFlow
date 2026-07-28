package com.rayflow.server.service;

import com.rayflow.common.exception.BusinessException;
import com.rayflow.common.result.ResultCode;
import com.rayflow.server.config.properties.RayflowCoreProperties;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.stereotype.Service;
import org.springframework.util.StringUtils;

import java.time.Instant;
import java.time.Duration;
import java.util.List;
import java.util.Locale;
import java.util.Set;

@Service
public class EditionService {

    public static final String COMMUNITY = "community";
    public static final String ENTERPRISE = "enterprise";

    private static final Set<String> SUPPORTED_EDITIONS = Set.of(COMMUNITY, ENTERPRISE);

    private final RayflowCoreProperties coreProperties;
    private final InstallationIdentityService installationIdentityService;
    private final PulseAgentClient pulseAgentClient;
    private volatile LicenseInfo cachedLicenseInfo;
    private volatile Instant cacheExpiresAt = Instant.EPOCH;

    @Autowired
    public EditionService(
            RayflowCoreProperties coreProperties,
            InstallationIdentityService installationIdentityService,
            PulseAgentClient pulseAgentClient) {
        this.coreProperties = coreProperties;
        this.installationIdentityService = installationIdentityService;
        this.pulseAgentClient = pulseAgentClient;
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
        Instant now = Instant.now();
        LicenseInfo cached = cachedLicenseInfo;
        if (cached != null && cacheExpiresAt.isAfter(now)) {
            return cached;
        }
        if (!isEnterprise() || !StringUtils.hasText(coreProperties.licenseKey())) {
            cachedLicenseInfo = null;
            cacheExpiresAt = Instant.EPOCH;
            return null;
        }
        try {
            PulseAgentClient.LicenseSnapshot snapshot = pulseAgentClient.evaluate(
                    "rayflow",
                    edition(),
                    coreProperties.licenseKey(),
                    installationIdentityService.getInstallationId(),
                    Duration.ofSeconds(10));
            if (!Boolean.TRUE.equals(snapshot.isLicensed())) {
                cachedLicenseInfo = null;
                cacheExpiresAt = Instant.EPOCH;
                return null;
            }
            if (StringUtils.hasText(snapshot.expiresAt())
                    && !Instant.parse(snapshot.expiresAt()).isAfter(now)) {
                cachedLicenseInfo = null;
                cacheExpiresAt = Instant.EPOCH;
                return null;
            }
            LicenseInfo licenseInfo = new LicenseInfo(
                    snapshot.customer(),
                    snapshot.featureKeys() == null ? List.of() : snapshot.featureKeys(),
                    snapshot.expiresAt());
            cachedLicenseInfo = licenseInfo;
            cacheExpiresAt = now.plusSeconds(30);
            return licenseInfo;
        } catch (Exception ex) {
            cachedLicenseInfo = null;
            cacheExpiresAt = Instant.EPOCH;
            return null;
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
