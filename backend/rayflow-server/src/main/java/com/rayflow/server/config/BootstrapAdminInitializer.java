package com.rayflow.server.config;

import com.rayflow.server.model.entity.User;
import com.rayflow.server.model.enums.PlatformRole;
import com.rayflow.server.service.UserService;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.boot.ApplicationArguments;
import org.springframework.boot.ApplicationRunner;
import org.springframework.core.env.Environment;
import org.springframework.core.annotation.Order;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.stereotype.Component;

import java.util.Arrays;

/**
 * Creates the first administrator from explicit environment variables.
 */
@Slf4j
@Component
@Order(10)
@RequiredArgsConstructor
public class BootstrapAdminInitializer implements ApplicationRunner {

    private final UserService userService;
    private final PasswordEncoder passwordEncoder;
    private final Environment environment;

    @Value("${rayflow.admin.username:}")
    private String adminUsername;

    @Value("${rayflow.admin.password:}")
    private String adminPassword;

    @Override
    public void run(ApplicationArguments args) {
        if (userService.count() > 0) {
            return;
        }
        if (isBlank(adminUsername) || isBlank(adminPassword)) {
            if (isProd()) {
                throw new IllegalStateException("No users exist. Set RAYFLOW_ADMIN_USERNAME and RAYFLOW_ADMIN_PASSWORD for first boot.");
            }
            log.warn("No users exist and bootstrap admin credentials are not configured.");
            return;
        }

        if (isProd() && isWeakBootstrapPassword(adminPassword)) {
            throw new IllegalStateException("RAYFLOW_ADMIN_PASSWORD is too weak for production.");
        }

        createInitialSuperAdmin(adminUsername.trim(), adminPassword);
    }

    private void createInitialSuperAdmin(String username, String password) {
        User user = new User();
        user.setUsername(username);
        user.setEmail(username);
        user.setPassword(passwordEncoder.encode(password));
        user.setNickname("Super Admin");
        user.setRole(PlatformRole.SUPER_ADMIN);
        user.setStatus(1);
        userService.save(user);
        log.info("Initial super admin created: {}", username);
    }

    private boolean isProd() {
        return Arrays.asList(environment.getActiveProfiles()).contains("prod");
    }

    private static boolean isBlank(String value) {
        return value == null || value.isBlank();
    }

    private static boolean isWeakBootstrapPassword(String value) {
        String normalized = value.trim().toLowerCase();
        return normalized.length() < 12
                || normalized.equals("admin")
                || normalized.equals("admin123")
                || normalized.contains("change-me");
    }
}
