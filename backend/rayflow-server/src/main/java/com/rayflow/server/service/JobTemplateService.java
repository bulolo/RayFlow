package com.rayflow.server.service;

import com.rayflow.server.model.enums.JobTypeCompatibility;
import com.baomidou.mybatisplus.core.metadata.IPage;
import com.baomidou.mybatisplus.core.conditions.query.LambdaQueryWrapper;
import com.baomidou.mybatisplus.extension.plugins.pagination.Page;
import com.baomidou.mybatisplus.extension.service.impl.ServiceImpl;
import com.rayflow.common.exception.BusinessException;
import com.rayflow.common.result.ResultCode;
import com.rayflow.server.mapper.JobTemplateMapper;
import com.rayflow.server.model.entity.JobTemplate;
import com.rayflow.server.model.enums.ResourceStatus;
import com.rayflow.server.model.vo.SortRequestParams;
import lombok.RequiredArgsConstructor;
import org.springframework.stereotype.Service;
import org.springframework.util.StringUtils;

import java.util.List;
import java.util.Set;

@Service
@RequiredArgsConstructor
public class JobTemplateService extends ServiceImpl<JobTemplateMapper, JobTemplate> {

    private static final Set<String> TEMPLATE_SORT_FIELDS = Set.of("id", "templateName", "templateCategory", "sortOrder", "updatedAt");

    private final TenantAccessService tenantAccessService;

    public List<String> listCategories(String jobType) {
        return baseMapper.selectObjs(new LambdaQueryWrapper<JobTemplate>()
                .eq(!isAllJobTypes(jobType), JobTemplate::getJobType, isAllJobTypes(jobType) ? null : normalizeJobType(jobType))
                .select(JobTemplate::getTemplateCategory)
                .isNotNull(JobTemplate::getTemplateCategory)
                .ne(JobTemplate::getTemplateCategory, "")
                .groupBy(JobTemplate::getTemplateCategory)
                .orderByAsc(JobTemplate::getTemplateCategory))
                .stream()
                .map(String::valueOf)
                .toList();
    }

    public List<JobTemplate> listTemplates(String keyword, String category, Boolean activeOnly, String sort, String order, String jobType) {
        return buildTemplateQuery(keyword, category, activeOnly, sort, order, jobType).list();
    }

    public IPage<JobTemplate> pageTemplates(Page<JobTemplate> page, String keyword, String category, Boolean activeOnly, String sort, String order, String jobType) {
        return buildTemplateQuery(keyword, category, activeOnly, sort, order, jobType).page(page);
    }

    private com.baomidou.mybatisplus.extension.conditions.query.LambdaQueryChainWrapper<JobTemplate> buildTemplateQuery(String keyword, String category, Boolean activeOnly, String sort, String order, String jobType) {
        SortRequestParams sorting = SortRequestParams.of(sort, order, "sortOrder", TEMPLATE_SORT_FIELDS);
        boolean ascending = sorting.isAscending();
        String normalizedKeyword = StringUtils.hasText(keyword) ? keyword.trim() : null;
        return lambdaQuery()
                .eq(!isAllJobTypes(jobType), JobTemplate::getJobType, isAllJobTypes(jobType) ? null : normalizeJobType(jobType))
                .eq(StringUtils.hasText(category), JobTemplate::getTemplateCategory, category == null ? null : category.trim())
                .eq(Boolean.TRUE.equals(activeOnly), JobTemplate::getStatus, ResourceStatus.ACTIVE.value())
                .and(StringUtils.hasText(normalizedKeyword), wrapper -> wrapper
                        .like(JobTemplate::getTemplateName, normalizedKeyword)
                        .or()
                        .like(JobTemplate::getTemplateCategory, normalizedKeyword)
                        .or()
                        .like(JobTemplate::getJobTags, normalizedKeyword)
                        .or()
                        .like(JobTemplate::getDescription, normalizedKeyword))
                .orderByAsc(sorting.isSort("templateCategory") && ascending, JobTemplate::getTemplateCategory)
                .orderByDesc(sorting.isSort("templateCategory") && !ascending, JobTemplate::getTemplateCategory)
                .orderByAsc(sorting.isSort("templateName") && ascending, JobTemplate::getTemplateName)
                .orderByDesc(sorting.isSort("templateName") && !ascending, JobTemplate::getTemplateName)
                .orderByAsc(sorting.isSort("sortOrder") && ascending, JobTemplate::getSortOrder)
                .orderByDesc(sorting.isSort("sortOrder") && !ascending, JobTemplate::getSortOrder)
                .orderByAsc(sorting.isSort("updatedAt") && ascending, JobTemplate::getUpdatedAt)
                .orderByDesc(sorting.isSort("updatedAt") && !ascending, JobTemplate::getUpdatedAt)
                .orderByAsc(sorting.isSort("id") && ascending, JobTemplate::getId)
                .orderByDesc(sorting.isSort("id") && !ascending, JobTemplate::getId)
                .orderByAsc(!sorting.isSort("templateCategory"), JobTemplate::getTemplateCategory)
                .orderByAsc(!sorting.isSort("sortOrder"), JobTemplate::getSortOrder)
                .orderByDesc(!sorting.isSort("id"), JobTemplate::getId);
    }

    public JobTemplate getRequired(Long id) {
        JobTemplate template = lambdaQuery()
                .eq(JobTemplate::getId, id)
                .last("LIMIT 1")
                .one();
        if (template == null) {
            throw new BusinessException(ResultCode.NOT_FOUND);
        }
        return template;
    }

    public void createTemplate(JobTemplate template) {
        tenantAccessService.requirePlatformAdmin();
        normalize(template);
        validateUnique(template, null);
        save(template);
    }

    public void updateTemplate(Long id, JobTemplate template) {
        tenantAccessService.requirePlatformAdmin();
        JobTemplate existing = getRequired(id);
        template.setId(existing.getId());
        // Older clients omit this field: never accidentally convert a Shell template to SQL.
        if (template.getJobType() == null) template.setJobType(existing.getJobType());
        normalize(template);
        validateUnique(template, id);
        updateById(template);
    }

    public void deleteTemplate(Long id) {
        tenantAccessService.requirePlatformAdmin();
        getRequired(id);
        if (!removeById(id)) {
            throw new BusinessException(ResultCode.NOT_FOUND);
        }
    }

    private void validateUnique(JobTemplate template, Long currentId) {
        Long duplicateCount = lambdaQuery()
                .eq(JobTemplate::getJobType, template.getJobType())
                .eq(JobTemplate::getTemplateCategory, template.getTemplateCategory())
                .eq(JobTemplate::getTemplateName, template.getTemplateName())
                .ne(currentId != null, JobTemplate::getId, currentId)
                .count();
        if (duplicateCount > 0) {
            throw new BusinessException(ResultCode.BAD_REQUEST.getCode(), "同类型同分类下模板名称已存在");
        }
    }

    private static void normalize(JobTemplate template) {
        template.setJobType(normalizeJobType(template.getJobType()));
        if (!StringUtils.hasText(template.getTemplateName())) {
            throw new BusinessException(ResultCode.BAD_REQUEST.getCode(), "模板名称不能为空");
        }
        if (!StringUtils.hasText(template.getTemplateCategory())) {
            throw new BusinessException(ResultCode.BAD_REQUEST.getCode(), "模板分类不能为空");
        }
        if (!StringUtils.hasText(template.getContent())) {
            throw new BusinessException(ResultCode.BAD_REQUEST.getCode(), "模板内容不能为空");
        }
        template.setTemplateName(template.getTemplateName().trim());
        template.setTemplateCategory(template.getTemplateCategory().trim());
        template.setDescription(StringUtils.hasText(template.getDescription()) ? template.getDescription().trim() : null);
        template.setJobTags(StringUtils.hasText(template.getJobTags()) ? template.getJobTags().trim() : null);
        template.setContent(template.getContent().trim());
        if ("FLINK_UDF".equals(template.getJobType())) {
            if (!StringUtils.hasText(template.getMainClass()) || !StringUtils.hasText(template.getUdfFunctionName())) {
                throw new BusinessException(ResultCode.BAD_REQUEST.getCode(), "Flink UDF 模板必须填写 SQL 函数名和 Java 类全名");
            }
            if (!template.getMainClass().matches("[A-Za-z_$][A-Za-z0-9_$]*(\\.[A-Za-z_$][A-Za-z0-9_$]*)+")) {
                throw new BusinessException(ResultCode.BAD_REQUEST.getCode(), "Java 类名必须是完整包名");
            }
            if (!template.getUdfFunctionName().matches("[A-Za-z_][A-Za-z0-9_]*")) {
                throw new BusinessException(ResultCode.BAD_REQUEST.getCode(), "SQL 函数名只能包含字母、数字和下划线");
            }
        } else {
            template.setMainClass(null);
            template.setUdfFunctionName(null);
        }
        template.setSortOrder(template.getSortOrder() == null ? 100 : template.getSortOrder());
        template.setStatus(StringUtils.hasText(template.getStatus()) ? template.getStatus().trim() : ResourceStatus.ACTIVE.value());
        if (!ResourceStatus.isActiveInactive(template.getStatus())) {
            throw new BusinessException(ResultCode.BAD_REQUEST.getCode(), "模板状态不合法");
        }
    }

    static String normalizeJobType(String value) {
        if (value == null) return "SQL";
        value = JobTypeCompatibility.normalizeType(value);
        if (!"SQL".equals(value) && !"SHELL".equals(value) && !"DB_SQL".equals(value) && !"FLINK_UDF".equals(value)) {
            throw new BusinessException(ResultCode.BAD_REQUEST.getCode(), "模板类型不合法");
        }
        return value;
    }

    private static boolean isAllJobTypes(String value) {
        return "ALL".equalsIgnoreCase(value);
    }
}
