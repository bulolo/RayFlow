package com.rayflow.server.controller;

import com.rayflow.server.config.SecurityConfig;
import com.rayflow.server.config.JwtAuthenticationFilter;
import com.rayflow.server.config.WebConfig;
import com.rayflow.server.security.AuditLogInterceptor;
import com.rayflow.server.security.AuthorizationInterceptor;
import com.rayflow.server.service.JwtService;
import com.rayflow.server.service.UserService;
import com.rayflow.server.model.entity.User;
import io.jsonwebtoken.Claims;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.autoconfigure.web.servlet.WebMvcTest;
import org.springframework.boot.test.mock.mockito.MockBean;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.test.context.ContextConfiguration;
import org.springframework.test.web.servlet.MockMvc;
import static org.springframework.security.test.web.servlet.request.SecurityMockMvcRequestPostProcessors.user;

import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.options;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.cookie;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.header;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.when;
import static org.mockito.Mockito.verifyNoInteractions;
import static org.mockito.ArgumentMatchers.any;

@WebMvcTest(AuthController.class)
@ContextConfiguration(classes = {AuthController.class, SecurityConfig.class, JwtAuthenticationFilter.class, WebConfig.class})
class AuthControllerSecurityTest {

    // Use the production cookie/header contract. The csrf() test helper replaces
    // the filter's token repository and can leak that replacement between tests.
    private static org.springframework.test.web.servlet.request.RequestPostProcessor browserCsrf() {
        return request -> {
            request.setCookies(new jakarta.servlet.http.Cookie("XSRF-TOKEN", "browser-token"));
            request.addHeader("X-XSRF-TOKEN", "browser-token");
            return request;
        };
    }

    @Autowired
    private MockMvc mockMvc;

    @MockBean
    private JwtService jwtService;

    @MockBean
    private UserService userService;

    @MockBean
    private PasswordEncoder passwordEncoder;

    @MockBean
    private AuthorizationInterceptor authorizationInterceptor;

    @MockBean
    private AuditLogInterceptor auditLogInterceptor;

    @Test
    void exposesCsrfRejectionToAllowedCrossOriginBrowser() throws Exception {
        String origin = "http://localhost:8001";
        mockMvc.perform(options("/api/auth/login")
                        .header("Origin", origin)
                        .header("Access-Control-Request-Method", "POST")
                        .header("Access-Control-Request-Headers", "Content-Type,X-XSRF-TOKEN"))
                .andExpect(status().isOk())
                .andExpect(header().string("Access-Control-Allow-Origin", origin));

        mockMvc.perform(post("/api/auth/login").header("Origin", origin))
                .andExpect(status().isForbidden())
                .andExpect(header().string("Access-Control-Allow-Origin", origin))
                .andExpect(header().string("Access-Control-Allow-Credentials", "true"))
                .andExpect(header().string("Access-Control-Expose-Headers",
                        "X-RayFlow-Error, Content-Disposition, X-RayFlow-Execution-Id"))
                .andExpect(header().string("X-RayFlow-Error", "CSRF_INVALID"));
        verifyNoInteractions(userService);
    }

    @BeforeEach
    void allowRequestsThroughMockInterceptors() throws Exception {
        when(authorizationInterceptor.preHandle(any(), any(), any())).thenReturn(true);
        when(auditLogInterceptor.preHandle(any(), any(), any())).thenReturn(true);
    }
    @Test
    void rejectsLoginWithoutCsrfToken() throws Exception {
        mockMvc.perform(post("/api/auth/login")
                        .contentType("application/json")
                        .content("{\"username\":\"admin\",\"password\":\"secret\"}"))
                .andExpect(status().isForbidden())
                .andExpect(header().string("X-RayFlow-Error", "CSRF_INVALID"))
                .andExpect(jsonPath("$.msg").value("请求安全校验失败，请重试；若持续失败，请刷新页面"));
        verifyNoInteractions(userService);
    }

    @Test
    void identifiesStaleCsrfTokenWithoutExecutingMutation() throws Exception {
        mockMvc.perform(post("/api/auth/login")
                        .cookie(new jakarta.servlet.http.Cookie("XSRF-TOKEN", "current-token"))
                        .header("X-XSRF-TOKEN", "stale-token")
                        .contentType("application/json")
                        .content("{\"username\":\"admin\",\"password\":\"secret\"}"))
                .andExpect(status().isForbidden())
                .andExpect(header().string("X-RayFlow-Error", "CSRF_INVALID"));
        verifyNoInteractions(userService);
    }

    @Test
    void exposesCsrfCookieForBrowserClients() throws Exception {
        mockMvc.perform(get("/api/auth/csrf"))
                .andExpect(status().isOk())
                .andExpect(cookie().exists("XSRF-TOKEN"));
    }

    @Test
    void acceptsBrowserMutationAfterFetchingFreshCsrfCookie() throws Exception {
        var tokenCookie = mockMvc.perform(get("/api/auth/csrf"))
                .andExpect(status().isOk())
                .andReturn().getResponse().getCookie("XSRF-TOKEN");
        org.junit.jupiter.api.Assertions.assertNotNull(tokenCookie);

        mockMvc.perform(post("/api/auth/logout").with(user("browser-user"))
                        .cookie(tokenCookie)
                        .header("X-XSRF-TOKEN", "stale-token"))
                .andExpect(status().isForbidden())
                .andExpect(header().string("X-RayFlow-Error", "CSRF_INVALID"))
                .andExpect(cookie().doesNotExist("rf_token"));

        mockMvc.perform(post("/api/auth/logout").with(user("browser-user"))
                        .cookie(tokenCookie)
                        .header("X-XSRF-TOKEN", tokenCookie.getValue()))
                .andExpect(status().isOk())
                .andExpect(header().doesNotExist("X-RayFlow-Error"))
                .andExpect(cookie().maxAge("rf_token", 0));
    }

    @Test
    void logsInWithCsrfAndSetsHttpOnlyAuthCookie() throws Exception {
        User user = new User();
        user.setId(1L);
        user.setUsername("admin");
        user.setPassword("encoded-secret");
        user.setNickname("管理员");
        user.setRole("SUPER_ADMIN");
        user.setStatus(1);
        when(userService.findActiveByUsernameOrEmail("admin")).thenReturn(user);
        when(passwordEncoder.matches("secret", "encoded-secret")).thenReturn(true);
        when(jwtService.generateToken("admin", "SUPER_ADMIN")).thenReturn("signed-token");
        when(jwtService.getExpirationMs()).thenReturn(3600000L);

        mockMvc.perform(post("/api/auth/login")
                        .with(browserCsrf())
                        .contentType("application/json")
                        .content("{\"username\":\"admin\",\"password\":\"secret\"}"))
                .andExpect(status().isOk())
                .andExpect(cookie().value("rf_token", "signed-token"))
                .andExpect(cookie().httpOnly("rf_token", true))
                .andExpect(cookie().maxAge("rf_token", 3600));
    }

    @Test
    void logsInWithEmailAndSignsTokenWithUsername() throws Exception {
        User user = new User();
        user.setId(2L);
        user.setUsername("admin");
        user.setEmail("admin@example.com");
        user.setPassword("encoded-secret");
        user.setRole("SUPER_ADMIN");
        user.setStatus(1);
        when(userService.findActiveByUsernameOrEmail("admin@example.com")).thenReturn(user);
        when(passwordEncoder.matches("secret", "encoded-secret")).thenReturn(true);
        when(jwtService.generateToken("admin", "SUPER_ADMIN")).thenReturn("signed-token");
        when(jwtService.getExpirationMs()).thenReturn(3600000L);

        mockMvc.perform(post("/api/auth/login")
                        .with(browserCsrf())
                        .contentType("application/json")
                        .content("{\"username\":\"admin@example.com\",\"password\":\"secret\"}"))
                .andExpect(status().isOk())
                .andExpect(cookie().value("rf_token", "signed-token"));
    }

    @Test
    void marksAuthCookieSecureBehindHttpsProxy() throws Exception {
        User user = new User();
        user.setId(3L);
        user.setUsername("secure-user");
        user.setPassword("encoded-secret");
        user.setRole("USER");
        user.setStatus(1);
        when(userService.findActiveByUsernameOrEmail("secure-user")).thenReturn(user);
        when(passwordEncoder.matches("secret", "encoded-secret")).thenReturn(true);
        when(jwtService.generateToken("secure-user", "USER")).thenReturn("secure-token");
        when(jwtService.getExpirationMs()).thenReturn(3600000L);

        mockMvc.perform(post("/api/auth/login")
                        .with(browserCsrf())
                        .header("X-Forwarded-Proto", "https")
                        .contentType("application/json")
                        .content("{\"username\":\"secure-user\",\"password\":\"secret\"}"))
                .andExpect(status().isOk())
                .andExpect(cookie().secure("rf_token", true));
    }

    @Test
    void authenticatesBrowserRequestsFromAuthCookie() throws Exception {
        Claims claims = mock(Claims.class);
        when(claims.getSubject()).thenReturn("cookie-user");
        when(jwtService.parseToken("cookie-token")).thenReturn(claims);
        User user = new User();
        user.setUsername("cookie-user");
        user.setNickname("Cookie User");
        user.setRole("USER");
        user.setStatus(1);
        when(userService.findActiveByUsername("cookie-user")).thenReturn(user);

        mockMvc.perform(get("/api/auth/me").cookie(new jakarta.servlet.http.Cookie("rf_token", "cookie-token")))
                .andExpect(status().isOk());
    }

    @Test
    void allowsBearerApiRequestsWithoutCsrfToken() throws Exception {
        Claims claims = mock(Claims.class);
        when(claims.getSubject()).thenReturn("api-user");
        when(jwtService.parseToken("api-token")).thenReturn(claims);
        User user = new User();
        user.setUsername("api-user");
        user.setRole("USER");
        when(userService.findActiveByUsername("api-user")).thenReturn(user);

        mockMvc.perform(post("/api/auth/logout")
                        .header("Authorization", "Bearer api-token"))
                .andExpect(status().isOk())
                .andExpect(cookie().maxAge("rf_token", 0));
    }
}
