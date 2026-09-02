package com.rayflow.server.config;

import io.swagger.v3.oas.models.OpenAPI;
import io.swagger.v3.oas.models.Components;
import io.swagger.v3.oas.models.info.Contact;
import io.swagger.v3.oas.models.info.Info;
import io.swagger.v3.oas.models.info.License;
import io.swagger.v3.oas.models.security.SecurityScheme;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;

/**
 * Knife4j / OpenAPI 文档配置
 */
@Configuration
@lombok.RequiredArgsConstructor
public class SwaggerConfig {
    public static final String OPEN_API_KEY_SCHEME = "rayflowOpenApiKey";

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
}
