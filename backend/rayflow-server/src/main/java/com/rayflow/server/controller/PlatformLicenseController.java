package com.rayflow.server.controller;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.rayflow.common.result.R;
import com.rayflow.common.exception.BusinessException;
import com.rayflow.common.result.ResultCode;
import com.rayflow.server.security.RequirePlatformAdmin;
import com.rayflow.server.service.EditionService;
import io.swagger.v3.oas.annotations.Operation;
import io.swagger.v3.oas.annotations.tags.Tag;
import lombok.RequiredArgsConstructor;
import org.springframework.web.bind.annotation.DeleteMapping;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestPart;
import org.springframework.web.bind.annotation.RestController;
import org.springframework.web.multipart.MultipartFile;

import java.nio.charset.StandardCharsets;

@Tag(name = "Platform License")
@RestController
@RequestMapping("/api/platform")
@RequirePlatformAdmin
@RequiredArgsConstructor
public class PlatformLicenseController {

    private final EditionService editionService;
    private final ObjectMapper objectMapper;

    @Operation(summary = "上传许可证文件", operationId = "uploadPlatformLicense")
    @PostMapping(path = "/license:upload", consumes = "multipart/form-data")
    public R<Void> upload(@RequestPart("file") MultipartFile file) throws Exception {
        if (file == null || file.isEmpty() || file.getSize() > 1024 * 1024) {
            throw badRequest("许可证文件不能为空且不能超过 1MB");
        }
        String content = new String(file.getBytes(), StandardCharsets.UTF_8).trim();
        String licenseKey;
        try {
            licenseKey = extractLicenseKey(content);
        } catch (BusinessException ex) {
            throw ex;
        } catch (Exception ex) {
            throw badRequest("授权文件格式不正确，应为 Pulse 导出的 JSON 文件");
        }
        try {
            editionService.saveLicenseKey(licenseKey, null);
        } catch (IllegalArgumentException ex) {
            throw badRequest(ex.getMessage());
        }
        return R.ok();
    }

    @Operation(summary = "删除许可证", operationId = "deletePlatformLicense")
    @DeleteMapping("/license")
    public R<Void> clear() {
        editionService.clearLicenseKey();
        return R.ok();
    }

    private String extractLicenseKey(String content) throws Exception {
        if (content.startsWith("{") || content.startsWith("[")) {
            JsonNode root = objectMapper.readTree(content);
            for (String field : new String[]{"licenseKey", "license_key", "signed_token", "RAYFLOW_LICENSE_KEY"}) {
                JsonNode value = root.get(field);
                if (value != null && value.isTextual() && !value.asText().isBlank()) return value.asText().trim();
            }
            throw badRequest("授权文件中未找到 signed_token");
        }
        return content;
    }

    private BusinessException badRequest(String message) {
        return new BusinessException(ResultCode.BAD_REQUEST.getCode(), message);
    }
}
