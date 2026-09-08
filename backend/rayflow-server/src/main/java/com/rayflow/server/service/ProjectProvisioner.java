package com.rayflow.server.service;

import com.baomidou.mybatisplus.core.conditions.query.LambdaQueryWrapper;
import com.rayflow.server.mapper.ProjectMapper;
import com.rayflow.server.model.entity.Project;
import com.rayflow.server.model.entity.Tenant;
import lombok.RequiredArgsConstructor;
import org.springframework.stereotype.Service;

@Service
@RequiredArgsConstructor
public class ProjectProvisioner {
    private final ProjectMapper projectMapper;

    public Project provisionDefault(Tenant tenant, Long createdBy) {
        Project existing = projectMapper.selectOne(new LambdaQueryWrapper<Project>()
                .eq(Project::getTenantId, tenant.getId())
                .eq(Project::getIsDefault, true)
                .last("LIMIT 1"));
        if (existing != null) {
            return existing;
        }
        Project project = new Project();
        project.setProjectName("默认项目");
        project.setProjectKey("default");
        project.setDescription("工作空间默认项目");
        project.setStatus("ACTIVE");
        project.setIsDefault(true);
        project.setTenantId(tenant.getId());
        project.setCreatedBy(createdBy);
        projectMapper.insert(project);
        return project;
    }

    public Project provisionLearning(Tenant tenant, Long createdBy) {
        Project existing = projectMapper.selectOne(new LambdaQueryWrapper<Project>()
                .eq(Project::getTenantId, tenant.getId())
                .eq(Project::getProjectKey, "learning")
                .last("LIMIT 1"));
        if (existing != null) {
            return existing;
        }
        Project project = new Project();
        project.setProjectName("Learning");
        project.setProjectKey("learning");
        project.setDescription("RayFlow 学习示例项目");
        project.setStatus("ACTIVE");
        project.setIsDefault(false);
        project.setTenantId(tenant.getId());
        project.setCreatedBy(createdBy);
        projectMapper.insert(project);
        return project;
    }
}
