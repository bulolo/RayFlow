package com.rayflow.server.service;

import com.baomidou.mybatisplus.core.conditions.query.LambdaQueryWrapper;
import com.rayflow.common.exception.BusinessException;
import com.rayflow.common.result.ResultCode;
import com.rayflow.server.mapper.JobMapper;
import com.rayflow.server.model.entity.Job;
import com.rayflow.server.model.response.job.JobExportDocument;
import com.rayflow.server.model.response.job.JobImportResponse;
import com.rayflow.server.model.response.job.JobResponse;
import lombok.RequiredArgsConstructor;
import org.springframework.beans.BeanUtils;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.util.StringUtils;

import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

@Service
@RequiredArgsConstructor
public class JobMigrationTargetService {
    private final JobMapper jobMapper;
    private final JobService jobService;
    private final TenantAccessService tenantAccessService;
    private final WorkspacePermissionService permissionService;

    @Transactional
    public Map<String, Long> findExistingJobs(List<JobExportDocument.JobDefinition> definitions) {
        Map<String, Long> ids = new LinkedHashMap<>();
        Long tenantId = tenantAccessService.requireCurrentTenantId();
        for (var definition : definitions) {
            Job existing = jobMapper.selectOne(new LambdaQueryWrapper<Job>()
                    .eq(Job::getTenantId, tenantId)
                    .eq(Job::getJobName, definition.getJobName())
                    .last("FOR UPDATE"));
            if (existing == null) continue;
            if (!group(existing.getJobGroup()).equals(group(definition.getJobGroup()))) {
                throw invalid("目标已存在同名但目录不同的作业「" + definition.getJobName() + "」，请先调整名称或目录");
            }
            if (!existing.getJobType().equalsIgnoreCase(definition.getJobType())) {
                throw invalid("作业「" + definition.getJobName() + "」的来源与目标类型不同，不能覆盖");
            }
            permissionService.requireJobPermission(existing.getJobType(), "update");
            ids.put(definition.getJobName(), existing.getId());
        }
        return ids;
    }

    @Transactional
    public JobImportResponse updateSql(List<JobExportDocument.JobDefinition> definitions, Map<String, Long> targetIds) {
        List<JobResponse> updated = new ArrayList<>();
        for (var definition : definitions) {
            Long id = targetIds.get(definition.getJobName());
            if (id == null) continue;
            if (!"SQL".equalsIgnoreCase(definition.getJobType())) {
                throw invalid("已存在的作业「" + definition.getJobName() + "」不是 SQL 作业，请选择覆盖作业");
            }
            if (!StringUtils.hasText(definition.getContent())) {
                throw invalid("来源作业「" + definition.getJobName() + "」的 SQL 不能为空");
            }
            Job existing = jobService.getRequiredForTenant(id, tenantAccessService.requireCurrentTenantId());
            // Copy the target definition, never the source environment configuration.
            Job next = new Job();
            BeanUtils.copyProperties(existing, next);
            next.setContent(definition.getContent());
            next.setUpdatedAt(null);
            jobService.updateJob(id, next);
            updated.add(JobResponse.from(next));
        }
        return JobImportResponse.builder().importedCount(updated.size()).jobs(updated).warnings(List.of()).build();
    }

    private static String group(String value) {
        return value == null ? "" : value.trim().replaceAll("^/+|/+$", "");
    }

    private static BusinessException invalid(String message) {
        return new BusinessException(ResultCode.BAD_REQUEST.getCode(), message);
    }
}
