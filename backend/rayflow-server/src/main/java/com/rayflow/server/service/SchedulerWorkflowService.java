package com.rayflow.server.service;

import com.baomidou.mybatisplus.core.conditions.query.LambdaQueryWrapper;
import com.baomidou.mybatisplus.core.metadata.IPage;
import com.baomidou.mybatisplus.extension.plugins.pagination.Page;
import com.baomidou.mybatisplus.extension.service.impl.ServiceImpl;
import com.fasterxml.jackson.core.JsonProcessingException;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.rayflow.common.exception.BusinessException;
import com.rayflow.common.result.ResultCode;
import com.rayflow.server.config.properties.RayflowCoreProperties;
import com.rayflow.server.mapper.SchedulerExecutionMapper;
import com.rayflow.server.mapper.SchedulerNodeExecutionMapper;
import com.rayflow.server.mapper.SchedulerWorkflowMapper;
import com.rayflow.server.mapper.SchedulerWorkflowVersionMapper;
import com.rayflow.server.model.entity.SchedulerExecution;
import com.rayflow.server.model.entity.SchedulerNodeExecution;
import com.rayflow.server.model.entity.SchedulerWorkflow;
import com.rayflow.server.model.entity.SchedulerWorkflowVersion;
import com.rayflow.server.model.request.scheduler.SchedulerDefinitionRequest;
import com.rayflow.server.model.request.scheduler.SchedulerWorkflowRequest;
import com.rayflow.server.model.response.scheduler.SchedulerDefinitionResponse;
import com.rayflow.server.model.response.scheduler.SchedulerValidationResponse;
import com.rayflow.server.model.response.scheduler.SchedulerVersionResponse;
import com.rayflow.server.model.response.scheduler.SchedulerWorkflowResponse;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.util.StringUtils;

import java.util.ArrayList;
import java.util.List;

import static com.rayflow.server.model.enums.SchedulerConstants.CONCURRENT_POLICY_SERIAL_RUNS;
import static com.rayflow.server.model.enums.SchedulerConstants.EXECUTION_MODE_TOPOLOGY;
import static com.rayflow.server.model.enums.SchedulerConstants.EXECUTION_STATUS_RUNNING;
import static com.rayflow.server.model.enums.SchedulerConstants.FAILURE_STRATEGY_BLOCK_ALL;
import static com.rayflow.server.model.enums.SchedulerConstants.WORKFLOW_STATUS_PAUSED;

@Slf4j
@Service
@RequiredArgsConstructor
public class SchedulerWorkflowService extends ServiceImpl<SchedulerWorkflowMapper, SchedulerWorkflow> {

    private final TenantAccessService tenantAccessService;
    private final SchedulerWorkflowDefinitionService definitionService;
    private final SchedulerWorkflowVersionMapper versionMapper;
    private final SchedulerExecutionMapper executionMapper;
    private final SchedulerNodeExecutionMapper nodeExecutionMapper;
    private final SchedulerExecutionLogService executionLogService;
    private final ObjectMapper objectMapper;
    private final RayflowCoreProperties coreProperties;

    public IPage<SchedulerWorkflow> pageWorkflows(Page<SchedulerWorkflow> page, String keyword, String status) {
        String normalizedKeyword = StringUtils.hasText(keyword) ? keyword.trim() : null;
        return lambdaQuery()
                .eq(SchedulerWorkflow::getTenantId, tenantAccessService.requireCurrentTenantId())
                .and(StringUtils.hasText(normalizedKeyword), wrapper -> wrapper
                        .like(SchedulerWorkflow::getWorkflowName, normalizedKeyword)
                        .or()
                        .like(SchedulerWorkflow::getDescription, normalizedKeyword)
                        .or()
                        .like(SchedulerWorkflow::getPeriod, normalizedKeyword)
                        .or()
                        .like(SchedulerWorkflow::getCron, normalizedKeyword))
                .eq(StringUtils.hasText(status), SchedulerWorkflow::getStatus, status)
                .orderByDesc(SchedulerWorkflow::getId)
                .page(page);
    }

    public List<SchedulerWorkflow> listWorkflows(String keyword, String status) {
        String normalizedKeyword = StringUtils.hasText(keyword) ? keyword.trim() : null;
        return lambdaQuery()
                .eq(SchedulerWorkflow::getTenantId, tenantAccessService.requireCurrentTenantId())
                .and(StringUtils.hasText(normalizedKeyword), wrapper -> wrapper
                        .like(SchedulerWorkflow::getWorkflowName, normalizedKeyword)
                        .or()
                        .like(SchedulerWorkflow::getDescription, normalizedKeyword)
                        .or()
                        .like(SchedulerWorkflow::getPeriod, normalizedKeyword)
                        .or()
                        .like(SchedulerWorkflow::getCron, normalizedKeyword))
                .eq(StringUtils.hasText(status), SchedulerWorkflow::getStatus, status)
                .orderByDesc(SchedulerWorkflow::getId)
                .list();
    }

    public SchedulerWorkflowResponse toWorkflowResponse(SchedulerWorkflow workflow) {
        return SchedulerWorkflowResponse.from(
                workflow,
                definitionService.countNodes(workflow.getId()),
                latestVersionName(workflow.getId()),
                latestExecutionStatus(workflow.getId())
        );
    }

    @Transactional
    public SchedulerWorkflowResponse createWorkflow(SchedulerWorkflowRequest request) {
        Long tenantId = tenantAccessService.requireCurrentTenantId();
        validateUniqueName(request.getWorkflowName(), tenantId, null);
        SchedulerWorkflow workflow = new SchedulerWorkflow();
        applyWorkflowRequest(workflow, request);
        workflow.setTenantId(tenantId);
        workflow.setCreatedBy(tenantAccessService.requireCurrentUser().getId());
        save(workflow);
        return toWorkflowResponse(workflow);
    }

    @Transactional
    public SchedulerWorkflowResponse updateWorkflow(Long id, SchedulerWorkflowRequest request) {
        SchedulerWorkflow workflow = getRequired(id);
        validateUniqueName(request.getWorkflowName(), workflow.getTenantId(), id);
        applyWorkflowRequest(workflow, request);
        updateById(workflow);
        return toWorkflowResponse(workflow);
    }

    @Transactional
    public void deleteWorkflow(Long id) {
        SchedulerWorkflow workflow = getRequired(id);
        assertNoRunningExecution(workflow);
        removeById(workflow.getId());
        deleteChildren(workflow);
    }

    public SchedulerWorkflow getRequired(Long id) {
        SchedulerWorkflow workflow = lambdaQuery()
                .eq(SchedulerWorkflow::getId, id)
                .eq(SchedulerWorkflow::getTenantId, tenantAccessService.requireCurrentTenantId())
                .last("LIMIT 1")
                .one();
        if (workflow == null) {
            throw new BusinessException(ResultCode.NOT_FOUND);
        }
        return workflow;
    }

    public SchedulerDefinitionResponse getDefinition(Long workflowId) {
        SchedulerWorkflow workflow = getRequired(workflowId);
        return definitionService.buildDefinitionResponse(workflow, toWorkflowResponse(workflow));
    }

    @Transactional
    public SchedulerDefinitionResponse updateDefinition(Long workflowId, SchedulerDefinitionRequest request) {
        SchedulerWorkflow workflow = getRequired(workflowId);
        assertNoRunningExecution(workflow, "工作流正在运行中，不能修改编排定义");
        return definitionService.updateDefinition(workflow, toWorkflowResponse(workflow), request);
    }

    public SchedulerValidationResponse validateCurrentDefinition(Long workflowId) {
        getRequired(workflowId);
        return definitionService.validateCurrentDefinition(workflowId);
    }

    public SchedulerValidationResponse validateDefinition(SchedulerDefinitionRequest request) {
        return definitionService.validateDefinition(request);
    }

    @Transactional
    public SchedulerVersionResponse publishVersion(Long workflowId, String remark) {
        SchedulerWorkflow workflow = getRequired(workflowId);
        SchedulerValidationResponse validation = validateCurrentDefinition(workflowId);
        if (!Boolean.TRUE.equals(validation.getValid()) || definitionService.countNodes(workflowId) == 0) {
            List<String> errors = new ArrayList<>(validation.getErrors());
            if (definitionService.countNodes(workflowId) == 0) {
                errors.add("工作流没有节点，不能发布版本");
            }
            throw new BusinessException(ResultCode.BAD_REQUEST.getCode(), String.join("; ", errors));
        }

        Integer nextVersionNo = nextVersionNo(workflowId);
        SchedulerWorkflowVersion version = new SchedulerWorkflowVersion();
        version.setWorkflowId(workflowId);
        version.setVersionNo(nextVersionNo);
        version.setVersionName("V" + nextVersionNo);
        version.setSnapshotJson(writeSnapshot(definitionService.buildDefinitionResponse(workflow, toWorkflowResponse(workflow))));
        version.setRemark(StringUtils.hasText(remark) ? remark.trim() : "发布工作流版本 " + version.getVersionName());
        version.setTenantId(workflow.getTenantId());
        version.setCreatedBy(tenantAccessService.requireCurrentUser().getId());
        versionMapper.insert(version);
        return SchedulerVersionResponse.from(version);
    }

    public List<SchedulerVersionResponse> listVersions(Long workflowId) {
        getRequired(workflowId);
        return versionMapper.selectList(new LambdaQueryWrapper<SchedulerWorkflowVersion>()
                        .eq(SchedulerWorkflowVersion::getWorkflowId, workflowId)
                        .eq(SchedulerWorkflowVersion::getTenantId, tenantAccessService.requireCurrentTenantId())
                        .orderByDesc(SchedulerWorkflowVersion::getVersionNo))
                .stream()
                .map(SchedulerVersionResponse::from)
                .toList();
    }

    private void assertNoRunningExecution(SchedulerWorkflow workflow) {
        assertNoRunningExecution(workflow, "工作流正在运行中，不能删除");
    }

    private void assertNoRunningExecution(SchedulerWorkflow workflow, String message) {
        Long runningCount = countRunningExecutions(workflow);
        if (runningCount != null && runningCount > 0) {
            throw new BusinessException(ResultCode.BAD_REQUEST.getCode(), message);
        }
    }

    private Long countRunningExecutions(SchedulerWorkflow workflow) {
        Long runningCount = executionMapper.selectCount(new LambdaQueryWrapper<SchedulerExecution>()
                .eq(SchedulerExecution::getWorkflowId, workflow.getId())
                .eq(SchedulerExecution::getTenantId, workflow.getTenantId())
                .eq(SchedulerExecution::getStatus, EXECUTION_STATUS_RUNNING));
        return runningCount;
    }

    private void applyWorkflowRequest(SchedulerWorkflow workflow, SchedulerWorkflowRequest request) {
        workflow.setWorkflowName(request.getWorkflowName().trim());
        workflow.setDescription(request.getDescription());
        workflow.setCron(trimToNull(request.getCron()));
        workflow.setPeriod(trimToNull(request.getPeriod()));
        workflow.setTimezone(defaultString(request.getTimezone(), coreProperties.timezone()));
        workflow.setStatus(defaultString(request.getStatus(), WORKFLOW_STATUS_PAUSED));
        workflow.setExecutionMode(defaultString(request.getExecutionMode(), EXECUTION_MODE_TOPOLOGY));
        workflow.setFailureStrategy(defaultString(request.getFailureStrategy(), FAILURE_STRATEGY_BLOCK_ALL));
        workflow.setConcurrentPolicy(defaultString(request.getConcurrentPolicy(), CONCURRENT_POLICY_SERIAL_RUNS));
        workflow.setAlertChannelId(request.getAlertChannelId());
    }

    private void validateUniqueName(String name, Long tenantId, Long currentId) {
        long count = lambdaQuery()
                .eq(SchedulerWorkflow::getTenantId, tenantId)
                .eq(SchedulerWorkflow::getWorkflowName, name.trim())
                .ne(currentId != null, SchedulerWorkflow::getId, currentId)
                .count();
        if (count > 0) {
            throw new BusinessException(ResultCode.BAD_REQUEST.getCode(), "工作流名称已存在");
        }
    }

    private void deleteDefinition(SchedulerWorkflow workflow) {
        definitionService.deleteDefinition(workflow);
    }

    private void deleteChildren(SchedulerWorkflow workflow) {
        deleteDefinition(workflow);
        versionMapper.delete(new LambdaQueryWrapper<SchedulerWorkflowVersion>()
                .eq(SchedulerWorkflowVersion::getWorkflowId, workflow.getId())
                .eq(SchedulerWorkflowVersion::getTenantId, workflow.getTenantId()));
        executionLogService.deleteByWorkflow(workflow.getId(), workflow.getTenantId());
        nodeExecutionMapper.delete(new LambdaQueryWrapper<SchedulerNodeExecution>()
                .eq(SchedulerNodeExecution::getWorkflowId, workflow.getId())
                .eq(SchedulerNodeExecution::getTenantId, workflow.getTenantId()));
        executionMapper.delete(new LambdaQueryWrapper<SchedulerExecution>()
                .eq(SchedulerExecution::getWorkflowId, workflow.getId())
                .eq(SchedulerExecution::getTenantId, workflow.getTenantId()));
    }

    private String latestVersionName(Long workflowId) {
        SchedulerWorkflowVersion version = latestVersion(workflowId);
        return version == null ? null : version.getVersionName();
    }

    private SchedulerWorkflowVersion latestVersion(Long workflowId) {
        return versionMapper.selectOne(new LambdaQueryWrapper<SchedulerWorkflowVersion>()
                .eq(SchedulerWorkflowVersion::getWorkflowId, workflowId)
                .eq(SchedulerWorkflowVersion::getTenantId, tenantAccessService.requireCurrentTenantId())
                .orderByDesc(SchedulerWorkflowVersion::getVersionNo)
                .last("LIMIT 1"));
    }

    private String latestExecutionStatus(Long workflowId) {
        SchedulerExecution execution = executionMapper.selectOne(new LambdaQueryWrapper<SchedulerExecution>()
                .eq(SchedulerExecution::getWorkflowId, workflowId)
                .eq(SchedulerExecution::getTenantId, tenantAccessService.requireCurrentTenantId())
                .orderByDesc(SchedulerExecution::getId)
                .last("LIMIT 1"));
        return execution == null ? null : execution.getStatus();
    }

    private Integer nextVersionNo(Long workflowId) {
        SchedulerWorkflowVersion version = latestVersion(workflowId);
        return version == null ? 1 : version.getVersionNo() + 1;
    }

    private String writeSnapshot(SchedulerDefinitionResponse definition) {
        try {
            return objectMapper.writeValueAsString(definition);
        } catch (JsonProcessingException e) {
            throw new BusinessException(ResultCode.BAD_REQUEST.getCode(), "工作流版本快照序列化失败");
        }
    }

    private static String trimToNull(String value) {
        return StringUtils.hasText(value) ? value.trim() : null;
    }

    private static String defaultString(String value, String fallback) {
        return StringUtils.hasText(value) ? value.trim() : fallback;
    }

}
