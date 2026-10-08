package com.rayflow.server.service;

import com.baomidou.mybatisplus.core.metadata.IPage;
import com.baomidou.mybatisplus.extension.plugins.pagination.Page;
import com.baomidou.mybatisplus.extension.service.impl.ServiceImpl;
import com.rayflow.common.exception.BusinessException;
import com.rayflow.common.result.ResultCode;
import com.rayflow.server.mapper.TenantMapper;
import com.rayflow.server.model.constants.BuiltinResourceNames;
import com.rayflow.server.model.request.tenant.TenantRequest;
import com.rayflow.server.model.response.tenant.TenantResponse;
import com.rayflow.server.model.entity.Tenant;
import com.rayflow.server.model.entity.TenantUser;
import com.rayflow.server.model.entity.User;
import com.rayflow.server.model.enums.PlatformRole;
import com.rayflow.server.model.enums.ResourceStatus;
import com.rayflow.server.model.enums.TenantRole;
import lombok.RequiredArgsConstructor;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.stereotype.Service;
import org.springframework.util.StringUtils;
import org.springframework.transaction.annotation.Transactional;

import java.util.List;
import java.util.Map;
import java.util.Objects;
import java.util.stream.Collectors;

@Service
@RequiredArgsConstructor
public class TenantService extends ServiceImpl<TenantMapper, Tenant> {
    private final TenantUserService tenantUserService;
    private final UserService userService;
    private final PasswordEncoder passwordEncoder;
    private final BuiltinPaimonCatalogProvisioner builtinPaimonCatalogProvisioner;
    private final BuiltinNotificationChannelProvisioner builtinNotificationChannelProvisioner;
    private final WorkspaceRoleProvisioner workspaceRoleProvisioner;
    private final WorkspaceRoleAssignmentService workspaceRoleAssignmentService;

    public List<Tenant> listMyTenants(Long userId) {
        User user = userService.getById(userId);
        if (isPlatformAdmin(user)) {
            return lambdaQuery()
                    .orderByAsc(Tenant::getId)
                    .list();
        }
        List<Long> tenantIds = tenantIdsForUser(userId);
        if (tenantIds.isEmpty()) {
            return List.of();
        }
        return lambdaQuery()
                .in(Tenant::getId, tenantIds)
                .orderByAsc(Tenant::getId)
                .list();
    }

    public List<TenantResponse> listMyTenantResponses(Long userId, String keyword) {
        User user = userService.getById(userId);
        List<Tenant> tenants = buildTenantQuery(userId, keyword, user).list();
        Map<Long, String> roles = tenantRolesForUser(userId, user, tenants);
        return tenants.stream()
                .map(tenant -> TenantResponse.from(tenant, roles.getOrDefault(tenant.getId(), TenantRole.MEMBER)))
                .toList();
    }

    public IPage<TenantResponse> pageMyTenantResponses(Long userId, Page<Tenant> page, String keyword) {
        User user = userService.getById(userId);
        IPage<Tenant> tenantPage = buildTenantQuery(userId, keyword, user).page(page);
        Map<Long, String> roles = tenantRolesForUser(userId, user, tenantPage.getRecords());
        return tenantPage.convert(tenant -> TenantResponse.from(
                tenant, roles.getOrDefault(tenant.getId(), TenantRole.MEMBER)));
    }

    private Map<Long, String> tenantRolesForUser(Long userId, User user, List<Tenant> tenants) {
        if (isPlatformAdmin(user)) {
            return tenants.stream().collect(Collectors.toMap(Tenant::getId, ignored -> TenantRole.ADMIN));
        }
        if (tenants.isEmpty()) {
            return Map.of();
        }
        return tenantUserService.lambdaQuery()
                .eq(TenantUser::getUserId, userId)
                .in(TenantUser::getTenantId, tenants.stream().map(Tenant::getId).toList())
                .list()
                .stream()
                .collect(Collectors.toMap(
                        TenantUser::getTenantId,
                        TenantUser::getTenantRole,
                        (left, right) -> left));
    }

    public List<TenantResponse> listPlatformTenantResponses(String keyword) {
        return buildPlatformTenantQuery(keyword)
                .list()
                .stream()
                .map(TenantResponse::from)
                .toList();
    }

    public IPage<TenantResponse> pagePlatformTenantResponses(Page<Tenant> page, String keyword) {
        return buildPlatformTenantQuery(keyword)
                .page(page)
                .convert(TenantResponse::from);
    }

    public Tenant getRequiredById(Long id) {
        Tenant tenant = getById(id);
        if (tenant == null) {
            throw new BusinessException(ResultCode.NOT_FOUND);
        }
        return tenant;
    }

    public Tenant resolveTenantForUser(Long userId, String slug) {
        List<Tenant> tenants = listMyTenants(userId);
        if (tenants.isEmpty()) {
            throw new BusinessException(ResultCode.FORBIDDEN.getCode(), "当前账号尚未加入任何工作空间");
        }
        if (slug == null || slug.isBlank()) {
            return tenants.get(0);
        }
        return tenants.stream()
                .filter(item -> slug.equals(item.getTenantSlug()))
                .findFirst()
                .orElseThrow(() -> new BusinessException(ResultCode.FORBIDDEN.getCode(), "无权访问当前工作空间"));
    }

    @Transactional
    public Tenant createTenant(TenantRequest request, Long operatorUserId) {
        validateUnique(request.getTenantName(), request.getTenantSlug(), null);
        Tenant tenant = new Tenant();
        tenant.setTenantName(request.getTenantName().trim());
        tenant.setTenantSlug(request.getTenantSlug().trim());
        tenant.setStatus(normalizeStatus(request.getStatus()));
        tenant.setDescription(request.getDescription());
        applyInitialDefaults(tenant);
        tenant.setLocked(normalizeLocked(request.getLocked()));
        save(tenant);
        workspaceRoleProvisioner.ensureDefaults(tenant.getId());

        Long membershipUserId = resolveInitialTenantAdminUserId(request, operatorUserId);
        if (membershipUserId == null) {
            throw new BusinessException(ResultCode.BAD_REQUEST.getCode(), "缺少初始工作空间管理员，无法初始化成员");
        }
        TenantUser membership = new TenantUser();
        membership.setTenantId(tenant.getId());
        membership.setUserId(membershipUserId);
        membership.setTenantRole(TenantRole.ADMIN);
        tenantUserService.save(membership);
        workspaceRoleAssignmentService.assignSystemRole(tenant.getId(), membershipUserId,
                com.rayflow.server.security.WorkspaceRoleDefaults.ADMIN);

        builtinPaimonCatalogProvisioner.provision(tenant);
        builtinNotificationChannelProvisioner.provision(tenant.getId());
        return tenant;
    }

    public Tenant updateTenant(Long id, TenantRequest request) {
        Tenant tenant = getRequiredById(id);
        assertLockedTenantCanOnlyBeUnlocked(tenant, request);
        assertSystemTenantSlugUnchanged(tenant, request.getTenantSlug());
        validateUnique(request.getTenantName(), request.getTenantSlug(), id);
        tenant.setTenantName(request.getTenantName().trim());
        tenant.setTenantSlug(request.getTenantSlug().trim());
        tenant.setStatus(normalizeStatus(request.getStatus()));
        if (request.getLocked() != null) {
            tenant.setLocked(normalizeLocked(request.getLocked()));
        }
        tenant.setDescription(request.getDescription());
        updateById(tenant);
        return tenant;
    }

    public void deleteTenant(Long id) {
        Tenant tenant = getRequiredById(id);
        assertMutable(tenant);
        if (!removeById(id)) {
            throw new BusinessException(ResultCode.NOT_FOUND);
        }
    }

    private com.baomidou.mybatisplus.extension.conditions.query.LambdaQueryChainWrapper<Tenant> buildTenantQuery(
            Long userId, String keyword, User user) {
        String normalizedKeyword = normalizeKeyword(keyword);
        var query = lambdaQuery()
                .and(StringUtils.hasText(normalizedKeyword), wrapper -> wrapper
                        .like(Tenant::getTenantName, normalizedKeyword)
                        .or()
                        .like(Tenant::getTenantSlug, normalizedKeyword)
                        .or()
                        .like(Tenant::getDescription, normalizedKeyword)
                        .or()
                        .like(Tenant::getStatus, normalizedKeyword))
                .orderByAsc(Tenant::getId);
        if (!isPlatformAdmin(user)) {
            List<Long> tenantIds = tenantIdsForUser(userId);
            if (tenantIds.isEmpty()) {
                query.eq(Tenant::getId, -1L);
            } else {
                query.in(Tenant::getId, tenantIds);
            }
        }
        return query;
    }

    private List<Long> tenantIdsForUser(Long userId) {
        if (userId == null) {
            return List.of();
        }
        return tenantUserService.lambdaQuery()
                .eq(TenantUser::getUserId, userId)
                .list()
                .stream()
                .map(TenantUser::getTenantId)
                .distinct()
                .toList();
    }

    private com.baomidou.mybatisplus.extension.conditions.query.LambdaQueryChainWrapper<Tenant> buildPlatformTenantQuery(String keyword) {
        String normalizedKeyword = normalizeKeyword(keyword);
        return lambdaQuery()
                .and(StringUtils.hasText(normalizedKeyword), wrapper -> wrapper
                        .like(Tenant::getTenantName, normalizedKeyword)
                        .or()
                        .like(Tenant::getTenantSlug, normalizedKeyword)
                        .or()
                        .like(Tenant::getDescription, normalizedKeyword)
                        .or()
                        .like(Tenant::getStatus, normalizedKeyword))
                .orderByAsc(Tenant::getId);
    }

    private void validateUnique(String tenantName, String tenantSlug, Long currentId) {
        long sameName = lambdaQuery()
                .eq(Tenant::getTenantName, tenantName.trim())
                .ne(currentId != null, Tenant::getId, currentId)
                .count();
        if (sameName > 0) {
            throw new BusinessException(ResultCode.BAD_REQUEST.getCode(), "工作空间名称已存在");
        }

        long sameSlug = lambdaQuery()
                .eq(Tenant::getTenantSlug, tenantSlug.trim())
                .ne(currentId != null, Tenant::getId, currentId)
                .count();
        if (sameSlug > 0) {
            throw new BusinessException(ResultCode.BAD_REQUEST.getCode(), "工作空间标识已存在");
        }
    }

    private static void assertMutable(Tenant tenant) {
        if (isDefaultTenant(tenant)) {
            throw new BusinessException(ResultCode.BAD_REQUEST.getCode(), "系统默认工作空间由平台维护，不能删除");
        }
        if (Boolean.TRUE.equals(tenant.getLocked())) {
            throw new BusinessException(ResultCode.BAD_REQUEST.getCode(), "工作空间已锁定，请先解锁后再删除");
        }
    }

    private static void assertLockedTenantCanOnlyBeUnlocked(Tenant tenant, TenantRequest request) {
        if (!Boolean.TRUE.equals(tenant.getLocked())) {
            return;
        }
        if (!Boolean.FALSE.equals(request.getLocked())) {
            throw new BusinessException(ResultCode.BAD_REQUEST.getCode(), "工作空间已锁定，仅允许执行解锁操作");
        }
        boolean unchanged = Objects.equals(tenant.getTenantName(), request.getTenantName().trim())
                && Objects.equals(tenant.getTenantSlug(), request.getTenantSlug().trim())
                && Objects.equals(tenant.getStatus(), normalizeStatus(request.getStatus()))
                && Objects.equals(normalizeOptionalTextForComparison(tenant.getDescription()), normalizeOptionalTextForComparison(request.getDescription()));
        if (!unchanged) {
            throw new BusinessException(ResultCode.BAD_REQUEST.getCode(), "工作空间已锁定，解锁时不能同时修改其他信息");
        }
    }

    private static void assertSystemTenantSlugUnchanged(Tenant tenant, String nextSlug) {
        if (isDefaultTenant(tenant) && !BuiltinResourceNames.DEFAULT_TENANT_SLUG.equals(nextSlug == null ? null : nextSlug.trim())) {
            throw new BusinessException(ResultCode.BAD_REQUEST.getCode(), "系统默认工作空间标识不能修改");
        }
    }

    private static boolean isDefaultTenant(Tenant tenant) {
        return BuiltinResourceNames.DEFAULT_TENANT_SLUG.equals(tenant.getTenantSlug());
    }

    private static String normalizeStatus(String status) {
        return status == null || status.isBlank() ? ResourceStatus.ACTIVE.value() : status.trim().toUpperCase();
    }

    private static boolean normalizeLocked(Boolean locked) {
        return Boolean.TRUE.equals(locked);
    }

    private static String normalizeOptionalTextForComparison(String value) {
        return value == null || value.isBlank() ? "" : value.trim();
    }

    public static void applyInitialDefaults(Tenant tenant) {
        tenant.setDefaultParallelism(SystemDefaultsService.DEFAULT_PARALLELISM);
        tenant.setSavepointRetention(SystemDefaultsService.DEFAULT_SAVEPOINT_RETENTION);
        tenant.setJobVersionRetention(SystemDefaultsService.DEFAULT_JOB_VERSION_RETENTION);
        tenant.setWorkflowVersionRetention(SystemDefaultsService.DEFAULT_WORKFLOW_VERSION_RETENTION);
        tenant.setJobExecutionRetention(SystemDefaultsService.DEFAULT_JOB_EXECUTION_RETENTION);
    }

    private Long resolveInitialTenantAdminUserId(TenantRequest request, Long operatorUserId) {
        User operator = userService.getById(operatorUserId);
        if (operator == null) {
            throw new BusinessException(ResultCode.NOT_FOUND.getCode(), "开通工作空间的操作用户不存在");
        }
        if (!isPlatformAdmin(operator)) {
            return operator.getId();
        }

        return createInitialTenantAdmin(request).getId();
    }

    private User createInitialTenantAdmin(TenantRequest request) {
        String adminUsername = normalizeRequiredValue(request.getAdminUsername(), "平台开通工作空间时必须填写初始管理员账号");

        User existing = resolveInitialTenantAdminExistingUser(adminUsername, request.getAdminPassword());
        if (existing != null) {
            return existing;
        }

        String adminPassword = normalizeRequiredValue(request.getAdminPassword(), "初始管理员不存在时必须填写密码");
        if (adminPassword.length() < 8) {
            throw new BusinessException(ResultCode.BAD_REQUEST.getCode(), "初始管理员密码至少 8 位");
        }

        User tenantAdmin = new User();
        tenantAdmin.setUsername(adminUsername);
        tenantAdmin.setPassword(passwordEncoder.encode(adminPassword));
        tenantAdmin.setNickname(normalizeOptionalValue(request.getAdminNickname()));
        tenantAdmin.setEmail(normalizeOptionalValue(request.getAdminEmail()));
        tenantAdmin.setRole(PlatformRole.USER);
        tenantAdmin.setStatus(1);
        userService.save(tenantAdmin);
        return tenantAdmin;
    }

    private User resolveInitialTenantAdminExistingUser(String identifier, String password) {
        if (password == null || password.isBlank()) {
            return userService.findByUsernameOrEmail(identifier);
        }
        return userService.findByUsername(identifier);
    }

    private static String normalizeRequiredValue(String value, String message) {
        if (value == null || value.isBlank()) {
            throw new BusinessException(ResultCode.BAD_REQUEST.getCode(), message);
        }
        return value.trim();
    }

    private static String normalizeOptionalValue(String value) {
        if (value == null) {
            return null;
        }
        String normalized = value.trim();
        return normalized.isEmpty() ? null : normalized;
    }

    private static String normalizeKeyword(String keyword) {
        if (keyword == null) {
            return null;
        }
        String normalized = keyword.trim();
        return normalized.isEmpty() ? null : normalized;
    }

    private static boolean isPlatformAdmin(User user) {
        return user != null && PlatformRole.SUPER_ADMIN.equalsIgnoreCase(user.getRole());
    }
}
