package com.rayflow.server.service;

import com.rayflow.common.exception.BusinessException;
import org.junit.jupiter.api.Test;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertThrows;

class TenantUserServiceTest {

    @Test
    void preservesPasswordWhitespaceInsteadOfSilentlyChangingCredentials() {
        String password = " password ";

        assertEquals(password, TenantUserService.validateNewUserPassword(password));
    }

    @Test
    void rejectsBlankAndShortPasswords() {
        assertThrows(BusinessException.class, () -> TenantUserService.validateNewUserPassword("        "));
        assertThrows(BusinessException.class, () -> TenantUserService.validateNewUserPassword("short"));
    }
}
