package com.rayflow.server.config;

import org.springframework.boot.info.BuildProperties;
import org.springframework.beans.factory.ObjectProvider;
import org.springframework.stereotype.Component;
import org.springframework.util.StringUtils;

/**
 * Provides the application version from build metadata instead of runtime env.
 */
@Component
public class AppVersionProvider {

    private static final String FALLBACK_VERSION = "dev";

    private final BuildProperties buildProperties;

    public AppVersionProvider(ObjectProvider<BuildProperties> buildPropertiesProvider) {
        this.buildProperties = buildPropertiesProvider.getIfAvailable();
    }

    public String getVersion() {
        if (buildProperties != null && StringUtils.hasText(buildProperties.getVersion())) {
            return buildProperties.getVersion();
        }
        return FALLBACK_VERSION;
    }
}
