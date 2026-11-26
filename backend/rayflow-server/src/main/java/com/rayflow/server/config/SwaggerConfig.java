package com.rayflow.server.config;

import io.swagger.v3.oas.models.Components;
import io.swagger.v3.oas.models.OpenAPI;
import io.swagger.v3.oas.models.PathItem;
import io.swagger.v3.oas.models.info.Contact;
import io.swagger.v3.oas.models.info.Info;
import io.swagger.v3.oas.models.info.License;
import io.swagger.v3.oas.models.media.ComposedSchema;
import io.swagger.v3.oas.models.media.Content;
import io.swagger.v3.oas.models.media.MediaType;
import io.swagger.v3.oas.models.media.ObjectSchema;
import io.swagger.v3.oas.models.media.Schema;
import io.swagger.v3.oas.models.responses.ApiResponse;
import io.swagger.v3.oas.models.security.SecurityScheme;
import org.springdoc.core.customizers.OpenApiCustomizer;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;

import java.util.Collections;
import java.util.Set;

/**
 * Knife4j / OpenAPI 文档配置
 */
@Configuration
@lombok.RequiredArgsConstructor
public class SwaggerConfig {
    public static final String OPEN_API_KEY_SCHEME = "rayflowOpenApiKey";
    public static final String ERROR_SCHEMA_REF = "#/components/schemas/RVoid";
    private static final String NULL_SCHEMA = "NoResponseData";
    private static final Set<String> PUBLIC_READ_PATHS = Set.of(
            "/api/health", "/api/auth/csrf", "/api/platform/settings");

    private final AppVersionProvider appVersionProvider;

    @Bean
    public OpenAPI openAPI() {
        return new OpenAPI()
                .components(new Components().addSecuritySchemes(
                        OPEN_API_KEY_SCHEME,
                        new SecurityScheme()
                                .type(SecurityScheme.Type.APIKEY)
                                .in(SecurityScheme.In.HEADER)
                                .name("X-RayFlow-API-Key")
                                .description("在来源工作空间的“设置 → 开放 API”中生成")))
                .info(new Info()
                        .title("RayFlow API")
                        .description("🐟 RayFlow - Flink/Fluss/Paimon 任务发布管理平台 API 文档")
                        .version(appVersionProvider.getVersion())
                        .contact(new Contact().name("RayFlow Team"))
                        .license(new License().name("Apache 2.0").url("https://www.apache.org/licenses/LICENSE-2.0"))
                );
    }

    @Bean
    public OpenApiCustomizer documentAuthenticationErrors() {
        return api -> api.getPaths().forEach((path, pathItem) -> {
            if (!path.startsWith("/api/")) {
                return;
            }
            pathItem.readOperationsMap().forEach((method, operation) -> {
                if (method == PathItem.HttpMethod.GET && PUBLIC_READ_PATHS.contains(path)) {
                    return;
                }
                var responses = operation.getResponses();
                if (path.startsWith("/api/open/v1/")) {
                    responses.putIfAbsent("401", errorResponse("开放 API 密钥缺失、无效或已停用"));
                    responses.putIfAbsent("403", errorResponse("开放 API 企业功能未启用"));
                    return;
                }
                String unauthorized = "/api/auth/login".equals(path) ? "登录凭据无效" : "登录会话缺失或失效";
                responses.putIfAbsent("401", errorResponse(unauthorized));
                responses.putIfAbsent("403", errorResponse("权限不足或请求安全校验失败"));
            });
        });
    }

    @Bean
    public OpenApiCustomizer documentNullableReferences() {
        return api -> {
            var schemas = api.getComponents().getSchemas();
            if (schemas == null) {
                return;
            }
            // OpenAPI 3.0 requires a separate null variant for nullable references.
            var nullSchema = new ObjectSchema();
            nullSchema.setNullable(true);
            nullSchema.setEnum(Collections.singletonList(null));
            schemas.put(NULL_SCHEMA, nullSchema);
            if (schemas.containsKey("RVoid")) {
                schemas.get("RVoid").getProperties().put("data", nullReference());
            }
            nullableProperties(schemas.get("FlinkDependencyComponentState"), "stored", "existing");
            nullableProperties(schemas.get("FlinkDependencyOverview"), "latestTask");
        };
    }

    private static void nullableProperties(Schema<?> schema, String... names) {
        if (schema == null) {
            return;
        }
        var properties = schema.getProperties();
        for (String name : names) {
            Schema<?> property = properties.get(name);
            properties.put(name, new ComposedSchema().addOneOfItem(property).addOneOfItem(nullReference()));
        }
    }

    private static Schema<?> nullReference() {
        return new Schema<>().$ref("#/components/schemas/" + NULL_SCHEMA);
    }

    private static ApiResponse errorResponse(String description) {
        return new ApiResponse().description(description).content(new Content().addMediaType(
                org.springframework.http.MediaType.APPLICATION_JSON_VALUE,
                new MediaType().schema(new Schema<>().$ref(ERROR_SCHEMA_REF))));
    }
}
