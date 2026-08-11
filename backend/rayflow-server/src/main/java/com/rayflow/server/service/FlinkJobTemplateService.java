package com.rayflow.server.service;

import com.baomidou.mybatisplus.core.metadata.IPage;
import com.baomidou.mybatisplus.core.conditions.query.LambdaQueryWrapper;
import com.baomidou.mybatisplus.extension.plugins.pagination.Page;
import com.baomidou.mybatisplus.extension.service.impl.ServiceImpl;
import com.rayflow.common.exception.BusinessException;
import com.rayflow.common.result.ResultCode;
import com.rayflow.server.mapper.FlinkJobTemplateMapper;
import com.rayflow.server.model.entity.FlinkJobTemplate;
import com.rayflow.server.model.enums.ResourceStatus;
import com.rayflow.server.model.vo.SortRequestParams;
import lombok.RequiredArgsConstructor;
import org.springframework.stereotype.Service;
import org.springframework.util.StringUtils;

import java.util.List;
import java.util.Set;

@Service
@RequiredArgsConstructor
public class FlinkJobTemplateService extends ServiceImpl<FlinkJobTemplateMapper, FlinkJobTemplate> {

    private static final Set<String> TEMPLATE_SORT_FIELDS = Set.of("id", "templateName", "templateCategory", "sortOrder", "updatedAt");

    private final TenantAccessService tenantAccessService;

    public List<String> listCategories() {
        return baseMapper.selectObjs(new LambdaQueryWrapper<FlinkJobTemplate>()
                .select(FlinkJobTemplate::getTemplateCategory)
                .isNotNull(FlinkJobTemplate::getTemplateCategory)
                .ne(FlinkJobTemplate::getTemplateCategory, "")
                .groupBy(FlinkJobTemplate::getTemplateCategory)
                .orderByAsc(FlinkJobTemplate::getTemplateCategory))
                .stream()
                .map(String::valueOf)
                .toList();
    }

    public List<FlinkJobTemplate> listTemplates(String keyword, String category, Boolean activeOnly, String sort, String order) {
        return buildTemplateQuery(keyword, category, activeOnly, sort, order).list();
    }

    public IPage<FlinkJobTemplate> pageTemplates(Page<FlinkJobTemplate> page, String keyword, String category, Boolean activeOnly, String sort, String order) {
        return buildTemplateQuery(keyword, category, activeOnly, sort, order).page(page);
    }

    private com.baomidou.mybatisplus.extension.conditions.query.LambdaQueryChainWrapper<FlinkJobTemplate> buildTemplateQuery(String keyword, String category, Boolean activeOnly, String sort, String order) {
        SortRequestParams sorting = SortRequestParams.of(sort, order, "sortOrder", TEMPLATE_SORT_FIELDS);
        boolean ascending = sorting.isAscending();
        String normalizedKeyword = StringUtils.hasText(keyword) ? keyword.trim() : null;
        return lambdaQuery()
                .eq(StringUtils.hasText(category), FlinkJobTemplate::getTemplateCategory, category == null ? null : category.trim())
                .eq(Boolean.TRUE.equals(activeOnly), FlinkJobTemplate::getStatus, ResourceStatus.ACTIVE.value())
                .and(StringUtils.hasText(normalizedKeyword), wrapper -> wrapper
                        .like(FlinkJobTemplate::getTemplateName, normalizedKeyword)
                        .or()
                        .like(FlinkJobTemplate::getTemplateCategory, normalizedKeyword)
                        .or()
                        .like(FlinkJobTemplate::getJobTags, normalizedKeyword)
                        .or()
                        .like(FlinkJobTemplate::getDescription, normalizedKeyword))
                .orderByAsc(sorting.isSort("templateCategory") && ascending, FlinkJobTemplate::getTemplateCategory)
                .orderByDesc(sorting.isSort("templateCategory") && !ascending, FlinkJobTemplate::getTemplateCategory)
                .orderByAsc(sorting.isSort("templateName") && ascending, FlinkJobTemplate::getTemplateName)
                .orderByDesc(sorting.isSort("templateName") && !ascending, FlinkJobTemplate::getTemplateName)
                .orderByAsc(sorting.isSort("sortOrder") && ascending, FlinkJobTemplate::getSortOrder)
                .orderByDesc(sorting.isSort("sortOrder") && !ascending, FlinkJobTemplate::getSortOrder)
                .orderByAsc(sorting.isSort("updatedAt") && ascending, FlinkJobTemplate::getUpdatedAt)
                .orderByDesc(sorting.isSort("updatedAt") && !ascending, FlinkJobTemplate::getUpdatedAt)
                .orderByAsc(sorting.isSort("id") && ascending, FlinkJobTemplate::getId)
                .orderByDesc(sorting.isSort("id") && !ascending, FlinkJobTemplate::getId)
                .orderByAsc(!sorting.isSort("templateCategory"), FlinkJobTemplate::getTemplateCategory)
                .orderByAsc(!sorting.isSort("sortOrder"), FlinkJobTemplate::getSortOrder)
                .orderByDesc(!sorting.isSort("id"), FlinkJobTemplate::getId);
    }

    public FlinkJobTemplate getRequired(Long id) {
        FlinkJobTemplate template = lambdaQuery()
                .eq(FlinkJobTemplate::getId, id)
                .last("LIMIT 1")
                .one();
        if (template == null) {
            throw new BusinessException(ResultCode.NOT_FOUND);
        }
        return template;
    }

    public void createTemplate(FlinkJobTemplate template) {
        tenantAccessService.requirePlatformAdmin();
        normalize(template);
        validateUnique(template, null);
        save(template);
    }

    public void updateTemplate(Long id, FlinkJobTemplate template) {
        tenantAccessService.requirePlatformAdmin();
        FlinkJobTemplate existing = getRequired(id);
        template.setId(existing.getId());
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

    private void validateUnique(FlinkJobTemplate template, Long currentId) {
        Long duplicateCount = lambdaQuery()
                .eq(FlinkJobTemplate::getTemplateCategory, template.getTemplateCategory())
                .eq(FlinkJobTemplate::getTemplateName, template.getTemplateName())
                .ne(currentId != null, FlinkJobTemplate::getId, currentId)
                .count();
        if (duplicateCount > 0) {
            throw new BusinessException(ResultCode.BAD_REQUEST.getCode(), "同分类下模板名称已存在");
        }
    }

    private static void normalize(FlinkJobTemplate template) {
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
        template.setSortOrder(template.getSortOrder() == null ? 100 : template.getSortOrder());
        template.setStatus(StringUtils.hasText(template.getStatus()) ? template.getStatus().trim() : ResourceStatus.ACTIVE.value());
        if (!ResourceStatus.isActiveInactive(template.getStatus())) {
            throw new BusinessException(ResultCode.BAD_REQUEST.getCode(), "模板状态不合法");
        }
    }
}
