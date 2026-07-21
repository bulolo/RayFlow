package com.rayflow.server.model.response.system;

import com.rayflow.server.model.entity.PlatformSettings;
import lombok.Builder;
import lombok.Data;

import java.time.LocalDateTime;

@Data
@Builder
public class PlatformSettingsResponse {

    private String platformName;
    private String platformTagline;
    private String logoUrl;
    private Boolean hideOpenSourceInfo;
    private String buildkitImage;
    private LocalDateTime updatedAt;

    public static PlatformSettingsResponse from(PlatformSettings settings) {
        return PlatformSettingsResponse.builder()
                .platformName(settings.getPlatformName())
                .platformTagline(settings.getPlatformTagline())
                .logoUrl(settings.getLogoUrl())
                .hideOpenSourceInfo(Boolean.TRUE.equals(settings.getHideOpenSourceInfo()))
                .buildkitImage(settings.getBuildkitImage())
                .updatedAt(settings.getUpdatedAt())
                .build();
    }
}
