package com.rayflow.server.config;

import com.rayflow.server.exception.JobSubmissionException;
import com.rayflow.server.security.AuditLogInterceptor;
import com.rayflow.server.security.AuditLogRequestFilter;
import com.rayflow.server.security.AuthorizationInterceptor;
import lombok.RequiredArgsConstructor;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.boot.web.servlet.FilterRegistrationBean;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;
import org.springframework.core.Ordered;
import org.springframework.http.HttpHeaders;
import org.springframework.web.servlet.config.annotation.CorsRegistry;
import org.springframework.web.servlet.config.annotation.InterceptorRegistry;
import org.springframework.web.servlet.config.annotation.WebMvcConfigurer;

import java.util.Arrays;

/**
 * Web MVC 配置 - CORS 跨域
 */
@Configuration
@RequiredArgsConstructor
public class WebConfig implements WebMvcConfigurer {

    private final AuthorizationInterceptor authorizationInterceptor;
    private final AuditLogInterceptor auditLogInterceptor;

    @Value("${RAYFLOW_CORS_ALLOWED_ORIGINS:http://localhost:8080,http://localhost:8001,http://localhost:3000}")
    private String corsAllowedOrigins;

    @Bean
    public FilterRegistrationBean<AuditLogRequestFilter> auditLogRequestFilter() {
        FilterRegistrationBean<AuditLogRequestFilter> registration = new FilterRegistrationBean<>();
        registration.setFilter(new AuditLogRequestFilter());
        registration.addUrlPatterns("/api/*");
        registration.setOrder(Ordered.HIGHEST_PRECEDENCE + 50);
        return registration;
    }

    @Override
    public void addCorsMappings(CorsRegistry registry) {
        String[] allowedOrigins = Arrays.stream(corsAllowedOrigins.split(","))
                .map(String::trim)
                .filter(origin -> !origin.isEmpty())
                .toArray(String[]::new);
        registry.addMapping("/**")
                .allowedOrigins(allowedOrigins)
                .allowedMethods("GET", "POST", "PUT", "DELETE", "PATCH", "OPTIONS")
                .allowedHeaders("*")
                .exposedHeaders(SecurityConfig.ERROR_HEADER, HttpHeaders.CONTENT_DISPOSITION,
                        JobSubmissionException.EXECUTION_ID_HEADER)
                .allowCredentials(true)
                .maxAge(3600);
    }

    @Override
    public void addInterceptors(InterceptorRegistry registry) {
        registry.addInterceptor(auditLogInterceptor)
                .addPathPatterns("/api/**");
        registry.addInterceptor(authorizationInterceptor)
                .addPathPatterns("/api/**");
    }
}
