package com.rayflow.server.service;

import com.baomidou.mybatisplus.extension.service.impl.ServiceImpl;
import com.rayflow.common.exception.BusinessException;
import com.rayflow.common.result.ResultCode;
import com.rayflow.server.mapper.PlatformSettingsMapper;
import com.rayflow.server.model.entity.PlatformSettings;
import com.rayflow.server.model.request.system.PlatformSettingsRequest;
import lombok.RequiredArgsConstructor;
import org.springframework.stereotype.Service;
import org.springframework.util.StringUtils;

@Service
@RequiredArgsConstructor
public class PlatformSettingsService extends ServiceImpl<PlatformSettingsMapper, PlatformSettings> {

    private static final int SETTINGS_ID = 1;
    private static final String DEFAULT_PLATFORM_NAME = "RayFlow";
    private static final String DEFAULT_PLATFORM_TAGLINE = "数据开发治理平台";
    private static final String DEFAULT_BUILDKIT_IMAGE = "https://ccr.ccs.tencentyun.com/rayflow/buildkit:buildx-stable-1";

    private final TenantAccessService tenantAccessService;
    private final EditionService editionService;

    public PlatformSettings getSettings() {
        PlatformSettings settings = getById(SETTINGS_ID);
        if (settings != null) {
            normalizeDefaults(settings);
            return settings;
        }
        PlatformSettings defaults = new PlatformSettings();
        defaults.setId(SETTINGS_ID);
        defaults.setPlatformName(DEFAULT_PLATFORM_NAME);
        defaults.setPlatformTagline(DEFAULT_PLATFORM_TAGLINE);
        defaults.setLogoUrl("");
        defaults.setHideOpenSourceInfo(false);
        defaults.setBuildkitImage(DEFAULT_BUILDKIT_IMAGE);
        save(defaults);
        return defaults;
    }

    public PlatformSettings updateSettings(PlatformSettingsRequest request) {
        tenantAccessService.requirePlatformAdmin();
        PlatformSettings settings = getSettings();
        if (brandingChanged(settings, request)) {
            editionService.requireFeature("platform_branding");
        }
        settings.setPlatformName(requireText(request.getPlatformName(), "平台名称不能为空"));
        settings.setPlatformTagline(requireText(request.getPlatformTagline(), "平台副标题不能为空"));
        settings.setLogoUrl(normalizeLogoUrl(request.getLogoUrl()));
        settings.setHideOpenSourceInfo(Boolean.TRUE.equals(request.getHideOpenSourceInfo()));
        settings.setBuildkitImage(normalizeBuildkitImage(request.getBuildkitImage()));
        updateById(settings);
        return getSettings();
    }

    private static boolean brandingChanged(PlatformSettings settings, PlatformSettingsRequest request) {
        return !settings.getPlatformName().equals(request.getPlatformName().trim())
                || !settings.getPlatformTagline().equals(request.getPlatformTagline().trim())
                || !settings.getLogoUrl().equals(normalizeLogoUrl(request.getLogoUrl()))
                || Boolean.TRUE.equals(settings.getHideOpenSourceInfo())
                        != Boolean.TRUE.equals(request.getHideOpenSourceInfo());
    }

    private static void normalizeDefaults(PlatformSettings settings) {
        if (!StringUtils.hasText(settings.getPlatformName())) {
            settings.setPlatformName(DEFAULT_PLATFORM_NAME);
        }
        if (!StringUtils.hasText(settings.getPlatformTagline())) {
            settings.setPlatformTagline(DEFAULT_PLATFORM_TAGLINE);
        }
        if (settings.getLogoUrl() == null) {
            settings.setLogoUrl("");
        }
        if (settings.getHideOpenSourceInfo() == null) {
            settings.setHideOpenSourceInfo(false);
        }
        if (!StringUtils.hasText(settings.getBuildkitImage())) {
            settings.setBuildkitImage(DEFAULT_BUILDKIT_IMAGE);
        }
    }

    private static String requireText(String value, String message) {
        if (!StringUtils.hasText(value)) {
            throw new BusinessException(ResultCode.BAD_REQUEST.getCode(), message);
        }
        return value.trim();
    }

    private static String normalizeLogoUrl(String value) {
        if (!StringUtils.hasText(value)) {
            return "";
        }
        String trimmed = value.trim();
        if (!(trimmed.startsWith("/") || trimmed.startsWith("http://") || trimmed.startsWith("https://"))) {
            throw new BusinessException(ResultCode.BAD_REQUEST.getCode(), "Logo URL 必须以 /、http:// 或 https:// 开头");
        }
        return trimmed;
    }

    private static String normalizeBuildkitImage(String value) {
        if (!StringUtils.hasText(value)) {
            return "";
        }
        String trimmed = value.trim();
        if (trimmed.contains(" ") || trimmed.contains("\n") || trimmed.contains("\r") || trimmed.contains("\t")) {
            throw new BusinessException(ResultCode.BAD_REQUEST.getCode(), "BuildKit 镜像不能包含空白字符");
        }
        String lower = trimmed.toLowerCase();
        if (lower.startsWith("http://") || lower.startsWith("https://")) {
            String withoutScheme = trimmed.substring(trimmed.indexOf("://") + 3);
            if (!StringUtils.hasText(withoutScheme) || !withoutScheme.contains("/") || withoutScheme.endsWith("/")) {
                throw new BusinessException(ResultCode.BAD_REQUEST.getCode(), "BuildKit 镜像格式应为 https://registry/namespace/image:tag");
            }
            String imageName = withoutScheme.substring(withoutScheme.indexOf("/") + 1);
            if (!imageName.contains(":")) {
                throw new BusinessException(ResultCode.BAD_REQUEST.getCode(), "BuildKit 镜像必须包含 tag，例如 :buildx-stable-1");
            }
            return trimmed;
        }
        throw new BusinessException(ResultCode.BAD_REQUEST.getCode(), "BuildKit 镜像必须以 http:// 或 https:// 开头");
    }
}
