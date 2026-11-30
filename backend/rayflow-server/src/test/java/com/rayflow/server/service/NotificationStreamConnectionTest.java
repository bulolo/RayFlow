package com.rayflow.server.service;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.rayflow.server.config.JwtAuthenticationFilter;
import com.rayflow.server.config.SchedulerExecutorConfig;
import com.rayflow.server.config.SecurityConfig;
import com.rayflow.server.controller.NotificationRecordController;
import com.rayflow.server.mapper.NotificationRecordMapper;
import com.rayflow.server.mapper.UserMapper;
import com.rayflow.server.model.entity.User;
import io.jsonwebtoken.Claims;
import jakarta.servlet.DispatcherType;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import org.apache.coyote.AbstractProtocol;
import org.junit.jupiter.api.Test;
import org.springframework.boot.autoconfigure.security.servlet.SecurityFilterAutoConfiguration;
import org.springframework.boot.autoconfigure.web.servlet.DispatcherServletAutoConfiguration;
import org.springframework.boot.autoconfigure.web.servlet.ServletWebServerFactoryAutoConfiguration;
import org.springframework.boot.task.ThreadPoolTaskSchedulerBuilder;
import org.springframework.boot.web.embedded.tomcat.TomcatWebServer;
import org.springframework.boot.web.servlet.context.AnnotationConfigServletWebServerApplicationContext;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;
import org.springframework.context.annotation.Import;
import org.springframework.core.env.MapPropertySource;
import org.springframework.scheduling.annotation.EnableScheduling;
import org.springframework.security.core.context.SecurityContextHolder;
import org.springframework.web.servlet.HandlerInterceptor;
import org.springframework.web.servlet.config.annotation.EnableWebMvc;
import org.springframework.web.servlet.config.annotation.InterceptorRegistry;
import org.springframework.web.servlet.config.annotation.WebMvcConfigurer;

import java.io.BufferedReader;
import java.io.InputStreamReader;
import java.net.InetAddress;
import java.net.Socket;
import java.nio.charset.StandardCharsets;
import java.util.Locale;
import java.util.Map;
import java.util.concurrent.TimeUnit;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertNotNull;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.when;

class NotificationStreamConnectionTest {

    @Test
    void releasesTomcatConnectionAfterSubscriberDisconnectsWithoutReceivingNotifications() throws Exception {
        try (var context = startServer()) {
            var server = (TomcatWebServer) context.getWebServer();
            var protocol = (AbstractProtocol<?>) server.getTomcat().getConnector().getProtocolHandler();
            // Tomcat's acceptor reserves one slot while waiting for the next connection.
            awaitConnectionCount(protocol, 1);
            for (int attempt = 0; attempt < 6; attempt++) {
                try (var socket = openStream(server)) {
                    assertNotNull(readUntil(streamReader(socket), "event:connected"));
                    assertEquals(2, protocol.getConnectionCount());
                    if (attempt % 2 == 0) {
                        socket.setSoLinger(true, 0); // Abrupt TCP reset.
                    } else {
                        // Let the initial event finish before sending FIN on an idle stream.
                        Thread.sleep(150);
                        socket.shutdownOutput();
                        awaitConnectionCount(protocol, 1);
                    }
                }
                awaitConnectionCount(protocol, 1);
            }
        }
    }

    @Test
    void authenticatedIdleStreamSendsHeartbeatAndCompletesWithoutProxyBuffering() throws Exception {
        try (var context = startServer()) {
            var server = (TomcatWebServer) context.getWebServer();
            try (var socket = openStream(server)) {
                var reader = streamReader(socket);
                assertTrue(reader.readLine().startsWith("HTTP/1.1 200"));
                boolean bufferingDisabled = false;
                for (String line; (line = reader.readLine()) != null && !line.isBlank();) {
                    bufferingDisabled |= line.toLowerCase(Locale.ROOT).equals("x-accel-buffering: no");
                }
                assertTrue(bufferingDisabled);
                assertNotNull(readUntil(reader, "event:connected"));
                assertNotNull(readUntil(reader, ":heartbeat"));
                assertTrue(reader.lines().noneMatch(line -> line.contains("\"code\":401")));
            }
            assertEquals("subscriber", context.getBean(WebConfig.class).asyncUsername);
        }
    }

    private static AnnotationConfigServletWebServerApplicationContext startServer() {
        var context = new AnnotationConfigServletWebServerApplicationContext();
        context.getEnvironment().getPropertySources().addFirst(new MapPropertySource("test", Map.of(
                "server.port", "0",
                "rayflow.notifications.heartbeat-interval-ms", "100",
                "rayflow.notifications.stream-timeout-ms", "1000"
        )));
        context.register(WebConfig.class);
        context.refresh();
        return context;
    }

    private static Socket openStream(TomcatWebServer server) throws Exception {
        var socket = new Socket(InetAddress.getLoopbackAddress(), server.getPort());
        socket.setSoTimeout(3000);
        socket.getOutputStream().write(("GET /api/notifications/stream HTTP/1.1\r\n"
                + "Host: localhost\r\nAccept: text/event-stream\r\nCookie: rf_token=test-token\r\n"
                + "Connection: close\r\n\r\n")
                .getBytes(StandardCharsets.US_ASCII));
        return socket;
    }

    private static BufferedReader streamReader(Socket socket) throws Exception {
        return new BufferedReader(new InputStreamReader(socket.getInputStream(), StandardCharsets.UTF_8));
    }

    private static String readUntil(BufferedReader reader, String expected) throws Exception {
        for (String line; (line = reader.readLine()) != null;) {
            if (line.equals(expected)) {
                return line;
            }
        }
        return null;
    }

    private static void awaitConnectionCount(AbstractProtocol<?> protocol, long expected) throws InterruptedException {
        long deadline = System.nanoTime() + TimeUnit.SECONDS.toNanos(4);
        while (protocol.getConnectionCount() != expected && System.nanoTime() < deadline) {
            Thread.sleep(50);
        }
        assertEquals(expected, protocol.getConnectionCount(), "Tomcat should release the closed stream");
    }

    @Configuration(proxyBeanMethods = false)
    @EnableWebMvc
    @EnableScheduling
    @Import({ServletWebServerFactoryAutoConfiguration.class, DispatcherServletAutoConfiguration.class,
            NotificationRecordController.class, NotificationRecordService.class, SchedulerExecutorConfig.class,
            SecurityConfig.class, JwtAuthenticationFilter.class, SecurityFilterAutoConfiguration.class})
    static class WebConfig implements WebMvcConfigurer {

        private volatile String asyncUsername;

        @Override
        public void addInterceptors(InterceptorRegistry registry) {
            registry.addInterceptor(new HandlerInterceptor() {
                @Override
                public boolean preHandle(HttpServletRequest request, HttpServletResponse response, Object handler) {
                    if (request.getDispatcherType() == DispatcherType.ASYNC) {
                        asyncUsername = SecurityContextHolder.getContext().getAuthentication().getName();
                    }
                    return true;
                }
            });
        }

        @Bean
        ObjectMapper objectMapper() {
            return new ObjectMapper();
        }

        @Bean
        JwtService jwtService() {
            var service = mock(JwtService.class);
            var claims = mock(Claims.class);
            when(claims.getSubject()).thenReturn("subscriber");
            when(service.parseToken("test-token")).thenReturn(claims);
            return service;
        }

        @Bean
        UserService userService() {
            var service = mock(UserService.class);
            var user = new User();
            user.setUsername("subscriber");
            user.setRole("USER");
            when(service.findActiveByUsername("subscriber")).thenReturn(user);
            return service;
        }

        @Bean
        UserMapper userMapper() {
            return mock(UserMapper.class);
        }

        @Bean
        ThreadPoolTaskSchedulerBuilder taskSchedulerBuilder() {
            return new ThreadPoolTaskSchedulerBuilder();
        }

        @Bean
        TenantAccessService tenantAccessService() {
            var service = mock(TenantAccessService.class);
            when(service.requireCurrentTenantId()).thenReturn(1L);
            return service;
        }

        @Bean
        NotificationRecordMapper notificationRecordMapper() {
            return mock(NotificationRecordMapper.class);
        }
    }
}
