package com.rayflow.server.config;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.rayflow.common.result.R;
import com.rayflow.common.result.ResultCode;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;
import org.springframework.http.HttpMethod;
import org.springframework.http.HttpStatus;
import org.springframework.http.HttpHeaders;
import org.springframework.http.MediaType;
import org.springframework.security.config.Customizer;
import org.springframework.security.config.annotation.web.builders.HttpSecurity;
import org.springframework.security.config.annotation.web.configuration.EnableWebSecurity;
import org.springframework.security.config.http.SessionCreationPolicy;
import org.springframework.security.crypto.bcrypt.BCryptPasswordEncoder;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.security.web.SecurityFilterChain;
import org.springframework.security.web.authentication.UsernamePasswordAuthenticationFilter;
import org.springframework.security.web.csrf.CookieCsrfTokenRepository;
import org.springframework.security.web.csrf.CsrfTokenRequestAttributeHandler;
import org.springframework.security.web.csrf.CsrfException;

import java.util.Set;

/**
 * Spring Security 配置
 * API 默认需要认证，仅放行登录、健康检查和公开平台外观。
 */
@Configuration
@EnableWebSecurity
@RequiredArgsConstructor
@Slf4j
public class SecurityConfig {

    static final String ERROR_HEADER = "X-RayFlow-Error";
    private final JwtAuthenticationFilter jwtAuthenticationFilter;
    private final ObjectMapper objectMapper;
    private static final MediaType APPLICATION_JSON_UTF8 = new MediaType("application", "json", java.nio.charset.StandardCharsets.UTF_8);
    private static final Set<String> CSRF_SAFE_METHODS = Set.of("GET", "HEAD", "TRACE", "OPTIONS");

    @Bean
    public SecurityFilterChain securityFilterChain(HttpSecurity http) throws Exception {
        CookieCsrfTokenRepository csrfTokenRepository = CookieCsrfTokenRepository.withHttpOnlyFalse();
        csrfTokenRepository.setCookiePath("/");
        CsrfTokenRequestAttributeHandler csrfRequestHandler = new CsrfTokenRequestAttributeHandler();
        csrfRequestHandler.setCsrfRequestAttributeName(null);

        http
            .cors(Customizer.withDefaults())
            .csrf(csrf -> csrf
                .csrfTokenRepository(csrfTokenRepository)
                .csrfTokenRequestHandler(csrfRequestHandler)
                .requireCsrfProtectionMatcher(request -> {
                    String authorization = request.getHeader(HttpHeaders.AUTHORIZATION);
                    boolean bearerRequest = authorization != null && authorization.startsWith("Bearer ");
                    boolean previewCollector = request.getRequestURI().startsWith("/internal/flink/sql-preview-results/");
                    boolean openApiRequest = request.getRequestURI().startsWith("/api/open/v1/");
                    return !CSRF_SAFE_METHODS.contains(request.getMethod())
                            && !bearerRequest && !previewCollector && !openApiRequest;
                })
            )
            .sessionManagement(session -> session.sessionCreationPolicy(SessionCreationPolicy.STATELESS))
            .exceptionHandling(exception -> exception
                .authenticationEntryPoint((request, response, authException) -> {
                    log.warn("SECURITY_REQUEST_REJECTED event=AUTHENTICATION_REQUIRED method={} path={} remoteAddr={}",
                            safeLogValue(request.getMethod()), safeLogValue(request.getRequestURI()),
                            safeLogValue(request.getRemoteAddr()));
                    response.setStatus(HttpStatus.UNAUTHORIZED.value());
                    response.setContentType(APPLICATION_JSON_UTF8.toString());
                    objectMapper.writeValue(response.getWriter(), R.fail(
                            ResultCode.UNAUTHORIZED.getCode(),
                            ResultCode.UNAUTHORIZED.getMessage()
                    ));
                })
                .accessDeniedHandler((request, response, accessDeniedException) -> {
                    boolean csrfFailure = accessDeniedException instanceof CsrfException;
                    log.warn("SECURITY_REQUEST_REJECTED event={} method={} path={} remoteAddr={}",
                            csrfFailure ? "CSRF_REJECTED" : "ACCESS_DENIED",
                            safeLogValue(request.getMethod()), safeLogValue(request.getRequestURI()),
                            safeLogValue(request.getRemoteAddr()));
                    response.setStatus(HttpStatus.FORBIDDEN.value());
                    response.setContentType(APPLICATION_JSON_UTF8.toString());
                    if (csrfFailure) response.setHeader(ERROR_HEADER, "CSRF_INVALID");
                    objectMapper.writeValue(response.getWriter(), R.fail(
                            ResultCode.FORBIDDEN.getCode(),
                            csrfFailure ? "请求安全校验失败，请重试；若持续失败，请刷新页面" : ResultCode.FORBIDDEN.getMessage()
                    ));
                })
            )
            .authorizeHttpRequests(auth -> auth
                // 放行健康检查和 API 文档
                .requestMatchers("/api/health", "/doc.html", "/webjars/**", "/v3/api-docs/**", "/swagger-ui/**", "/swagger-ui.html").permitAll()
                .requestMatchers("/api/auth/login", "/api/auth/csrf").permitAll()
                .requestMatchers(HttpMethod.GET, "/api/open/v1/**").permitAll()
                .requestMatchers(HttpMethod.POST,
                        "/api/open/v1/jobs/*:start",
                        "/api/open/v1/jobs/*:cancel",
                        "/api/open/v1/scheduler/workflows/*:start",
                        "/api/open/v1/scheduler/executions/*:cancel").permitAll()
                .requestMatchers("/internal/flink/sql-preview-results/**").permitAll()
                .requestMatchers(HttpMethod.GET, "/api/platform/settings").permitAll()
                .requestMatchers("/api/**").authenticated()
                .anyRequest().permitAll()
            )
            .addFilterBefore(jwtAuthenticationFilter, UsernamePasswordAuthenticationFilter.class);
        return http.build();
    }

    @Bean
    public PasswordEncoder passwordEncoder() {
        return new BCryptPasswordEncoder();
    }

    private static String safeLogValue(String value) {
        if (value == null) return "-";
        String normalized = value.replaceAll("[\\r\\n\\t]", " ").trim();
        return normalized.length() <= 512 ? normalized : normalized.substring(0, 512);
    }
}
