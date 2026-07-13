package com.rayflow.server.controller;

import com.rayflow.server.config.SecurityConfig;
import com.rayflow.server.config.JwtAuthenticationFilter;
import com.rayflow.server.service.JwtService;
import com.rayflow.server.service.UserService;
import com.rayflow.server.model.entity.User;
import io.jsonwebtoken.Claims;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.autoconfigure.web.servlet.WebMvcTest;
import org.springframework.boot.test.mock.mockito.MockBean;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.test.context.ContextConfiguration;
import org.springframework.test.web.servlet.MockMvc;
import static org.springframework.security.test.web.servlet.request.SecurityMockMvcRequestPostProcessors.csrf;

import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.cookie;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.when;

@WebMvcTest(AuthController.class)
@ContextConfiguration(classes = {AuthController.class, SecurityConfig.class, JwtAuthenticationFilter.class})
class AuthControllerSecurityTest {

    @Autowired
    private MockMvc mockMvc;

    @MockBean
    private JwtService jwtService;

    @MockBean
    private UserService userService;

    @MockBean
    private PasswordEncoder passwordEncoder;

    @Test
    void rejectsLoginWithoutCsrfToken() throws Exception {
        mockMvc.perform(post("/api/auth/login")
                        .contentType("application/json")
                        .content("{\"username\":\"admin\",\"password\":\"secret\"}"))
                .andExpect(status().isForbidden());
    }

    @Test
    void exposesCsrfCookieForBrowserClients() throws Exception {
        mockMvc.perform(get("/api/auth/csrf"))
                .andExpect(status().isOk())
                .andExpect(cookie().exists("XSRF-TOKEN"));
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
                        .with(csrf())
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
                        .with(csrf())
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
                        .with(csrf())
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
