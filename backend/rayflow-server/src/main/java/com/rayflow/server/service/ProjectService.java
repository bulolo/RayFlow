package com.rayflow.server.service;

import com.baomidou.mybatisplus.extension.service.impl.ServiceImpl;
import com.rayflow.common.exception.BusinessException;
import com.rayflow.common.result.ResultCode;
import com.rayflow.server.mapper.ProjectMapper;
import com.rayflow.server.model.entity.Project;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.stereotype.Service;

import java.util.List;

/**
 * 项目服务
 */
@Slf4j
@Service
@RequiredArgsConstructor
public class ProjectService extends ServiceImpl<ProjectMapper, Project> {

    private final TenantAccessService tenantAccessService;

    public List<Project> listCurrentTenantProjects() {
        return lambdaQuery()
                .eq(Project::getTenantId, tenantAccessService.requireCurrentTenantId())
                .orderByDesc(Project::getId)
                .list();
    }

    public Project getRequired(Long id) {
        Project project = lambdaQuery()
                .eq(Project::getId, id)
                .eq(Project::getTenantId, tenantAccessService.requireCurrentTenantId())
                .last("LIMIT 1")
                .one();
        if (project == null) {
            throw new BusinessException(ResultCode.NOT_FOUND);
        }
        return project;
    }

    public void createProject(Project project) {
        project.setTenantId(tenantAccessService.requireCurrentTenantId());
        project.setCreatedBy(tenantAccessService.requireCurrentUser().getId());
        save(project);
    }

    public void updateProject(Long id, Project project) {
        Project existing = getRequired(id);
        project.setId(existing.getId());
        project.setTenantId(existing.getTenantId());
        project.setCreatedBy(existing.getCreatedBy());
        updateById(project);
    }

    public void deleteProject(Long id) {
        getRequired(id);
        removeById(id);
    }
}
