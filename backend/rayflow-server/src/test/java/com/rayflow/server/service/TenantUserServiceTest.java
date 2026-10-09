package com.rayflow.server.service;

import com.rayflow.common.exception.BusinessException;
import com.rayflow.server.model.entity.User;
import com.rayflow.server.model.enums.PlatformRole;
import com.rayflow.server.model.request.tenant.UserUpdateRequest;
import org.junit.jupiter.api.Test;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;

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

    @Test
    void rejectsTenantAdminAttachingExistingUserFromAnotherTenant() {
        User operator = new User();
        operator.setRole(PlatformRole.USER);

        assertTrue(TenantUserService.shouldRejectCrossTenantExistingUserAttach(operator, false));
        assertFalse(TenantUserService.shouldRejectCrossTenantExistingUserAttach(operator, true));
    }

    @Test
    void allowsPlatformAdminAttachingExistingUserAcrossTenants() {
        User operator = new User();
        operator.setRole(PlatformRole.SUPER_ADMIN);

        assertFalse(TenantUserService.shouldRejectCrossTenantExistingUserAttach(operator, false));
    }

    @Test
    void rejectsTenantAdminMutatingGlobalFieldsForSharedAccount() {
        User operator = new User();
        operator.setRole(PlatformRole.USER);

        assertTrue(TenantUserService.shouldRejectCrossTenantGlobalAccountMutation(operator, true, true));
        assertFalse(TenantUserService.shouldRejectCrossTenantGlobalAccountMutation(operator, true, false));
        assertFalse(TenantUserService.shouldRejectCrossTenantGlobalAccountMutation(operator, false, true));
    }

    @Test
    void allowsPlatformAdminMutatingGlobalFieldsForSharedAccount() {
        User operator = new User();
        operator.setRole(PlatformRole.SUPER_ADMIN);

        assertFalse(TenantUserService.shouldRejectCrossTenantGlobalAccountMutation(operator, true, true));
    }

    @Test
    void detectsGlobalAccountFieldChanges() {
        User user = new User();
        user.setNickname("Alice");
        user.setEmail("alice@example.com");
        user.setStatus(1);

        UserUpdateRequest same = new UserUpdateRequest();
        same.setNickname("Alice");
        same.setEmail("alice@example.com");
        same.setStatus(1);
        assertFalse(TenantUserService.hasGlobalAccountChange(user, same));

        UserUpdateRequest roleOnly = new UserUpdateRequest();
        roleOnly.setWorkspaceRoleIds(java.util.List.of(5L));
        assertFalse(TenantUserService.hasGlobalAccountChange(user, roleOnly));

        UserUpdateRequest changed = new UserUpdateRequest();
        changed.setNickname("Alice");
        changed.setEmail("alice@example.com");
        changed.setStatus(0);
        assertTrue(TenantUserService.hasGlobalAccountChange(user, changed));
    }
}
