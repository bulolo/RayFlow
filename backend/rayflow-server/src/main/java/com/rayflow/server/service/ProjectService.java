package com.rayflow.server.service;

import com.baomidou.mybatisplus.extension.service.impl.ServiceImpl;
import com.rayflow.common.exception.BusinessException;
import com.rayflow.common.result.ResultCode;
import com.rayflow.server.mapper.ProjectMapper;
import com.rayflow.server.model.entity.Project;
import com.rayflow.server.model.request.project.ProjectRequest;
import com.rayflow.server.model.response.project.ProjectResponse;
import lombok.RequiredArgsConstructor;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.util.List;

@Service
@RequiredArgsConstructor
public class ProjectService extends ServiceImpl<ProjectMapper, Project> {
    private static final String ACTIVE = "ACTIVE";
    private static final String ARCHIVED = "ARCHIVED";

    private final TenantAccessService tenantAccessService;
    private final ProjectAccessService projectAccessService;

    public List<ProjectResponse> listCurrentProjects() {
        Long tenantId = tenantAccessService.requireCurrentTenantId();
        return lambdaQuery()
                .eq(Project::getTenantId, tenantId)
                .orderByDesc(Project::getIsDefault)
                .orderByAsc(Project::getProjectName)
                .orderByAsc(Project::getId)
                .list()
                .stream()
                .map(ProjectResponse::from)
                .toList();
    }

    @Transactional
    public ProjectResponse create(ProjectRequest request) {
        Long tenantId = tenantAccessService.requireCurrentTenantId();
        validateUnique(tenantId, request.getProjectName(), request.getProjectKey(), null);
        Project project = new Project();
        project.setProjectName(request.getProjectName().trim());
        project.setProjectKey(request.getProjectKey().trim());
        project.setDescription(request.getDescription());
        project.setStatus(ACTIVE);
        project.setIsDefault(false);
        project.setTenantId(tenantId);
        project.setCreatedBy(tenantAccessService.requireCurrentUser().getId());
        save(project);
        return ProjectResponse.from(project);
    }

    @Transactional
    public ProjectResponse update(Long id, ProjectRequest request) {
        Long tenantId = tenantAccessService.requireCurrentTenantId();
        Project project = projectAccessService.requireProjectForTenant(id, tenantId);
        validateUnique(tenantId, request.getProjectName(), request.getProjectKey(), id);
        project.setProjectName(request.getProjectName().trim());
        project.setProjectKey(request.getProjectKey().trim());
        project.setDescription(request.getDescription());
        updateById(project);
        return ProjectResponse.from(project);
    }

    @Transactional
    public ProjectResponse archive(Long id) {
        Long tenantId = tenantAccessService.requireCurrentTenantId();
        Project project = projectAccessService.requireProjectForTenant(id, tenantId);
        if (Boolean.TRUE.equals(project.getIsDefault())) {
            throw new BusinessException(ResultCode.BAD_REQUEST.getCode(), "默认项目不能归档");
        }
        project.setStatus(ARCHIVED);
        updateById(project);
        return ProjectResponse.from(project);
    }

    private void validateUnique(Long tenantId, String name, String key, Long currentId) {
        long sameName = lambdaQuery()
                .eq(Project::getTenantId, tenantId)
                .eq(Project::getProjectName, name.trim())
                .ne(currentId != null, Project::getId, currentId)
                .count();
        if (sameName > 0) {
            throw new BusinessException(ResultCode.BAD_REQUEST.getCode(), "项目名称已存在");
        }
        long sameKey = lambdaQuery()
                .eq(Project::getTenantId, tenantId)
                .eq(Project::getProjectKey, key.trim())
                .ne(currentId != null, Project::getId, currentId)
                .count();
        if (sameKey > 0) {
            throw new BusinessException(ResultCode.BAD_REQUEST.getCode(), "项目标识已存在");
        }
    }
}
