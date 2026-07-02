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

    private static final String SUPER_ADMIN_USERNAME = "superadmin@rayflow.cn";
    private static final String SUPER_ADMIN_PASSWORD = "superadmin123";
    private static final String DEFAULT_TENANT_ADMIN_USERNAME = "admin@rayflow.cn";
    private static final String DEFAULT_TENANT_ADMIN_PASSWORD = "admin123";

    private final UserService userService;
    private final PasswordEncoder passwordEncoder;
    private final Environment environment;

    @Value("${rayflow.admin.username:}")
    private String adminUsername;

    @Value("${rayflow.admin.password:}")
    private String adminPassword;

    @Override
    public void run(ApplicationArguments args) {
        if (isBlank(adminUsername) || isBlank(adminPassword)) {
            if (userService.count() == 0 && isProd()) {
                throw new IllegalStateException("No users exist. Set RAYFLOW_ADMIN_USERNAME and RAYFLOW_ADMIN_PASSWORD for first boot.");
            }
            if (userService.count() == 0) {
                log.warn("No users exist and bootstrap admin credentials are not configured.");
            }
            return;
        }

        if (isProd() && isWeakBootstrapPassword(adminPassword)) {
            throw new IllegalStateException("RAYFLOW_ADMIN_PASSWORD is too weak for production.");
        }

        migrateLegacyAdminIfNeeded();
        ensureUser(SUPER_ADMIN_USERNAME, SUPER_ADMIN_PASSWORD, "Super Admin", PlatformRole.SUPER_ADMIN);
        ensureUser(DEFAULT_TENANT_ADMIN_USERNAME, DEFAULT_TENANT_ADMIN_PASSWORD, "Tenant Admin", PlatformRole.USER);
    }

    private void migrateLegacyAdminIfNeeded() {
        User superAdmin = userService.findByUsername(SUPER_ADMIN_USERNAME);
        if (superAdmin != null) {
            return;
        }

        User legacyAdmin = userService.findByUsername(adminUsername);
        if (legacyAdmin == null) {
            return;
        }

        legacyAdmin.setUsername(SUPER_ADMIN_USERNAME);
        legacyAdmin.setEmail(SUPER_ADMIN_USERNAME);
        legacyAdmin.setNickname("Super Admin");
        legacyAdmin.setRole(PlatformRole.SUPER_ADMIN);
        legacyAdmin.setStatus(1);
        userService.updateById(legacyAdmin);
        log.info("Legacy bootstrap admin migrated to {}", SUPER_ADMIN_USERNAME);
    }

    private void ensureUser(String username, String password, String nickname, String role) {
        User existing = userService.findByUsername(username);
        if (existing != null) {
            existing.setEmail(username);
            existing.setNickname(nickname);
            existing.setRole(role);
            existing.setStatus(1);
            existing.setPassword(passwordEncoder.encode(password));
            userService.updateById(existing);
            return;
        }

        User user = new User();
        user.setUsername(username);
        user.setEmail(username);
        user.setPassword(passwordEncoder.encode(password));
        user.setNickname(nickname);
        user.setRole(role);
        user.setStatus(1);
        userService.save(user);
        log.info("Bootstrap user created: {}", username);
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
