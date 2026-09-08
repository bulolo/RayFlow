package com.rayflow.server.service;

import com.baomidou.mybatisplus.core.conditions.query.LambdaQueryWrapper;
import com.rayflow.common.exception.BusinessException;
import com.rayflow.common.result.ResultCode;
import com.rayflow.server.mapper.ProjectMapper;
import com.rayflow.server.model.entity.Project;
import jakarta.servlet.http.HttpServletRequest;
import lombok.RequiredArgsConstructor;
import org.springframework.stereotype.Service;
import org.springframework.util.StringUtils;
import org.springframework.web.context.request.RequestContextHolder;
import org.springframework.web.context.request.ServletRequestAttributes;

@Service
@RequiredArgsConstructor
public class ProjectAccessService {
    public static final String PROJECT_HEADER = "X-Project-Id";

    private final ProjectMapper projectMapper;
    private final TenantAccessService tenantAccessService;

    /**
     * Resolves the current project. Missing headers intentionally fall back to the
     * tenant default project so pre-project clients keep working during migration.
     */
    public Project requireCurrentProject() {
        Long tenantId = tenantAccessService.requireCurrentTenantId();
        HttpServletRequest request = ((ServletRequestAttributes) RequestContextHolder.currentRequestAttributes()).getRequest();
        String rawProjectId = request.getHeader(PROJECT_HEADER);
        if (!StringUtils.hasText(rawProjectId)) {
            return requireDefaultProject(tenantId);
        }
        try {
            return requireProjectForTenant(Long.valueOf(rawProjectId.trim()), tenantId);
        } catch (NumberFormatException exception) {
            throw new BusinessException(ResultCode.BAD_REQUEST.getCode(), "项目标识格式不正确");
        }
    }

    public Long requireCurrentProjectId() {
        return requireCurrentProject().getId();
    }

    public Project requireProjectForTenant(Long projectId, Long tenantId) {
        Project project = projectMapper.selectOne(new LambdaQueryWrapper<Project>()
                .eq(Project::getId, projectId)
                .eq(Project::getTenantId, tenantId)
                .last("LIMIT 1"));
        if (project == null) {
            throw new BusinessException(ResultCode.NOT_FOUND.getCode(), "项目不存在或不属于当前工作空间");
        }
        return project;
    }

    public Project requireDefaultProject(Long tenantId) {
        Project project = projectMapper.selectOne(new LambdaQueryWrapper<Project>()
                .eq(Project::getTenantId, tenantId)
                .eq(Project::getIsDefault, true)
                .last("LIMIT 1"));
        if (project == null) {
            throw new BusinessException(ResultCode.NOT_FOUND.getCode(), "当前工作空间尚未初始化默认项目");
        }
        return project;
    }
}
