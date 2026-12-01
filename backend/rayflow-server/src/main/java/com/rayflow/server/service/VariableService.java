package com.rayflow.server.service;

import com.baomidou.mybatisplus.core.metadata.IPage;
import com.baomidou.mybatisplus.extension.plugins.pagination.Page;
import com.baomidou.mybatisplus.extension.service.impl.ServiceImpl;
import com.rayflow.common.exception.BusinessException;
import com.rayflow.common.result.ResultCode;
import com.rayflow.server.mapper.JobMapper;
import com.rayflow.server.mapper.VariableMapper;
import com.rayflow.server.model.constants.BuiltinResourceNames;
import com.rayflow.server.model.request.resource.VariableRequest;
import com.rayflow.server.model.response.resource.VariableJobReferenceResponse;
import com.rayflow.server.model.response.resource.VariableResponse;
import com.rayflow.server.model.entity.Variable;
import com.rayflow.server.model.entity.Job;
import lombok.RequiredArgsConstructor;
import org.springframework.stereotype.Service;

import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.stream.Collectors;

@Service
@RequiredArgsConstructor
public class VariableService extends ServiceImpl<VariableMapper, Variable> {

    private static final String BUILTIN_PAIMON_CATALOG_VARIABLE = BuiltinResourceNames.PAIMON_CATALOG_VARIABLE;

    private final TenantAccessService tenantAccessService;
    private final JobMapper jobMapper;
    private final WorkspacePermissionService workspacePermissionService;

    public List<VariableResponse> listCurrentTenantVariables() {
        Long tenantId = tenantAccessService.requireCurrentTenantId();
        List<Variable> variables = buildTenantVariableQuery(tenantId).list();
        Map<String, Long> referenceCounts = loadReferenceCounts(tenantId, variables);
        return variables
                .stream()
                .map(variable -> toResponse(variable, referenceCounts.getOrDefault(variable.getVariableName(), 0L)))
                .toList();
    }

    public IPage<VariableResponse> pageCurrentTenantVariables(Page<Variable> page) {
        Long tenantId = tenantAccessService.requireCurrentTenantId();
        Page<Variable> variables = buildTenantVariableQuery(tenantId).page(page);
        Map<String, Long> referenceCounts = loadReferenceCounts(tenantId, variables.getRecords());
        return variables.convert(variable -> toResponse(variable, referenceCounts.getOrDefault(variable.getVariableName(), 0L)));
    }

    private com.baomidou.mybatisplus.extension.conditions.query.LambdaQueryChainWrapper<Variable> buildTenantVariableQuery(Long tenantId) {
        return lambdaQuery()
                .eq(Variable::getTenantId, tenantId)
                .orderByAsc(Variable::getVariableName);
    }

    private Map<String, Long> loadReferenceCounts(Long tenantId, List<Variable> variables) {
        if (variables.isEmpty()) return Map.of();
        Set<String> names = variables.stream().map(Variable::getVariableName).collect(Collectors.toSet());
        return countJobReferences(loadReferenceJobs(tenantId), names);
    }

    public List<VariableJobReferenceResponse> listJobReferences(Long variableId) {
        Variable variable = getRequired(variableId);
        return loadReferenceJobs(variable.getTenantId()).stream()
                .filter(job -> RuntimeVariableRenderer.referencedVariables(job.getContent(), job.getArgs())
                        .contains(variable.getVariableName()))
                .map(job -> new VariableJobReferenceResponse(job.getId(), job.getJobName(), job.getJobType()))
                .toList();
    }

    private List<Job> loadReferenceJobs(Long tenantId) {
        List<String> jobTypes = workspacePermissionService.jobTypesWithPermission("read");
        return jobTypes.isEmpty() ? List.of() : jobMapper.listVariableReferenceSources(tenantId, jobTypes);
    }

    static Map<String, Long> countJobReferences(List<Job> jobs, Set<String> names) {
        Map<String, Long> counts = new LinkedHashMap<>();
        for (Job job : jobs) {
            for (String name : RuntimeVariableRenderer.referencedVariables(job.getContent(), job.getArgs())) {
                if (names.contains(name)) {
                    counts.merge(name, 1L, Long::sum);
                }
            }
        }
        return counts;
    }

    public VariableResponse createVariable(VariableRequest request) {
        Long tenantId = tenantAccessService.requireCurrentTenantId();
        assertMutableName(request.getVariableName());
        validateUniqueName(request.getVariableName(), tenantId, null);

        Variable entity = new Variable();
        entity.setVariableName(normalizeName(request.getVariableName()));
        entity.setVariableValue(request.getVariableValue() == null ? "" : request.getVariableValue());
        entity.setDescription(trimToNull(request.getDescription()));
        entity.setTenantId(tenantId);
        save(entity);
        return toResponse(entity, null);
    }

    public VariableResponse updateVariable(Long id, VariableRequest request) {
        Variable existing = getRequired(id);
        assertMutable(existing);
        assertMutableName(request.getVariableName());
        validateUniqueName(request.getVariableName(), existing.getTenantId(), id);

        existing.setVariableName(normalizeName(request.getVariableName()));
        existing.setVariableValue(request.getVariableValue() == null ? "" : request.getVariableValue());
        existing.setDescription(trimToNull(request.getDescription()));
        updateById(existing);
        return toResponse(existing, null);
    }

    public void deleteVariable(Long id) {
        Variable existing = getRequired(id);
        assertMutable(existing);
        removeById(existing.getId());
    }

    public String renderSqlForCurrentTenant(String sql) {
        return renderSql(sql, tenantAccessService.requireCurrentTenantId());
    }

    public String renderSqlForCurrentTenant(String sql, Map<String, String> variableOverrides) {
        return renderSql(sql, tenantAccessService.requireCurrentTenantId(), variableOverrides);
    }

    public String renderSql(String sql, Long tenantId) {
        return renderText(sql, tenantId, Map.of(), true);
    }

    public String renderSql(String sql, Long tenantId, Map<String, String> variableOverrides) {
        return renderText(sql, tenantId, variableOverrides, true);
    }

    public String renderText(String value, Long tenantId, Map<String, String> variableOverrides, boolean failOnMissing) {
        if (value == null || value.isBlank()) {
            return value;
        }
        return RuntimeVariableRenderer.render(value, buildVariableMap(tenantId, variableOverrides), failOnMissing);
    }

    private Map<String, String> buildVariableMap(Long tenantId, Map<String, String> variableOverrides) {
        Map<String, String> variableMap = new LinkedHashMap<>();
        lambdaQuery()
                .eq(Variable::getTenantId, tenantId)
                .orderByAsc(Variable::getVariableName)
                .list()
                .forEach(item -> variableMap.put(item.getVariableName(), item.getVariableValue() == null ? "" : item.getVariableValue()));
        if (variableOverrides != null) {
            variableOverrides.forEach((key, value) -> {
                if (key != null && !key.isBlank()) {
                    variableMap.put(key.trim(), value == null ? "" : value);
                }
            });
        }
        return variableMap;
    }

    public Variable getRequired(Long id) {
        Variable entity = lambdaQuery()
                .eq(Variable::getId, id)
                .eq(Variable::getTenantId, tenantAccessService.requireCurrentTenantId())
                .last("LIMIT 1")
                .one();
        if (entity == null) {
            throw new BusinessException(ResultCode.NOT_FOUND);
        }
        return entity;
    }

    private void validateUniqueName(String name, Long tenantId, Long currentId) {
        long count = lambdaQuery()
                .eq(Variable::getTenantId, tenantId)
                .eq(Variable::getVariableName, normalizeName(name))
                .ne(currentId != null, Variable::getId, currentId)
                .count();
        if (count > 0) {
            throw new BusinessException(ResultCode.BAD_REQUEST.getCode(), "变量名已存在");
        }
    }

    private VariableResponse toResponse(Variable entity, Long referenceJobCount) {
        VariableResponse response = new VariableResponse();
        response.setId(entity.getId());
        response.setVariableName(entity.getVariableName());
        response.setVariableValue(entity.getVariableValue());
        response.setDescription(entity.getDescription());
        response.setSystemBuiltIn(isBuiltinPaimonCatalogVariable(entity.getVariableName()));
        response.setReferenceJobCount(referenceJobCount);
        response.setCreatedAt(entity.getCreatedAt());
        response.setUpdatedAt(entity.getUpdatedAt());
        return response;
    }

    private static void assertMutable(Variable variable) {
        if (isBuiltinPaimonCatalogVariable(variable.getVariableName())) {
            throw new BusinessException(ResultCode.BAD_REQUEST.getCode(), "内置 Paimon Catalog 变量由系统维护，不能修改或删除");
        }
    }

    private static void assertMutableName(String variableName) {
        if (isBuiltinPaimonCatalogVariable(normalizeName(variableName))) {
            throw new BusinessException(ResultCode.BAD_REQUEST.getCode(), "内置 Paimon Catalog 变量由系统维护，不能手动创建");
        }
    }

    private static boolean isBuiltinPaimonCatalogVariable(String variableName) {
        return BUILTIN_PAIMON_CATALOG_VARIABLE.equals(variableName);
    }

    private static String normalizeName(String value) {
        return value == null ? "" : value.trim().replaceAll("\\s+", "_");
    }

    private static String trimToNull(String value) {
        if (value == null) {
            return null;
        }
        String trimmed = value.trim();
        return trimmed.isEmpty() ? null : trimmed;
    }
}
