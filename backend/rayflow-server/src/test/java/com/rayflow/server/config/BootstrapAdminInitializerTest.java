package com.rayflow.server.config;

import com.rayflow.server.config.properties.RayflowDefaultTenantProperties;
import com.rayflow.server.config.properties.RayflowSuperAdminProperties;
import com.rayflow.server.mapper.UserMapper;
import com.rayflow.server.model.entity.User;
import com.rayflow.server.service.UserService;
import org.junit.jupiter.api.Test;
import org.springframework.core.env.Environment;
import org.springframework.security.crypto.password.PasswordEncoder;
import static org.mockito.ArgumentMatchers.*;
import static org.mockito.Mockito.*;

class BootstrapAdminInitializerTest {
    private final UserService users = mock(UserService.class);
    private final UserMapper mapper = mock(UserMapper.class);
    private final PasswordEncoder encoder = mock(PasswordEncoder.class);
    private final Environment environment = mock(Environment.class);

    private BootstrapAdminInitializer initializer(String password) {
        when(users.getBaseMapper()).thenReturn(mapper);
        return new BootstrapAdminInitializer(users, encoder, environment,
                new RayflowSuperAdminProperties("root", password),
                new RayflowDefaultTenantProperties(new RayflowDefaultTenantProperties.Admin("admin", password)));
    }

    @Test
    void existingIncludingDeletedAccountsAreNeverUpdatedOrReencoded() {
        when(mapper.existsBootstrapUsername(anyString())).thenReturn(true);
        var initializer = initializer(null);
        initializer.run(null);
        initializer.run(null);
        verify(users, never()).save(any(User.class));
        verify(users, never()).updateById(any(User.class));
        verifyNoInteractions(encoder);
    }

    @Test
    void newAccountsAreCreatedOnlyOnce() {
        when(mapper.existsBootstrapUsername("root")).thenReturn(false, true);
        when(mapper.existsBootstrapUsername("admin")).thenReturn(false, true);
        when(encoder.encode("initial-secret")).thenReturn("encoded");
        var initializer = initializer("initial-secret");
        initializer.run(null);
        initializer.run(null);
        verify(users, times(2)).save(argThat((User user) -> "encoded".equals(user.getPassword())
                && Integer.valueOf(1).equals(user.getStatus())));
        verify(encoder, times(2)).encode("initial-secret");
        verify(users, never()).updateById(any(User.class));
    }
}
