package com.rayflow.server.service;

import com.baomidou.mybatisplus.core.conditions.query.LambdaQueryWrapper;
import com.baomidou.mybatisplus.extension.plugins.pagination.Page;
import com.baomidou.mybatisplus.extension.service.impl.ServiceImpl;
import com.fasterxml.jackson.core.JsonProcessingException;
import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.rayflow.common.exception.BusinessException;
import com.rayflow.common.result.ResultCode;
import com.rayflow.server.config.properties.RayflowCoreProperties;
import com.rayflow.server.mapper.SchedulerExecutionMapper;
import com.rayflow.server.mapper.SchedulerNodeExecutionMapper;
import com.rayflow.server.mapper.SchedulerWorkflowMapper;
import com.rayflow.server.mapper.SchedulerWorkflowNodeMapper;
import com.rayflow.server.mapper.SchedulerWorkflowVersionMapper;
import com.rayflow.server.model.entity.SchedulerExecution;
import com.rayflow.server.model.entity.SchedulerNodeExecution;
import com.rayflow.server.model.entity.SchedulerWorkflow;
import com.rayflow.server.model.entity.SchedulerWorkflowNode;
import com.rayflow.server.model.entity.SchedulerWorkflowVersion;
import com.rayflow.server.model.entity.User;
import com.rayflow.server.model.request.scheduler.SchedulerDefinitionRequest;
import com.rayflow.server.model.request.scheduler.SchedulerWorkflowRequest;
import com.rayflow.server.model.request.scheduler.SchedulerWorkflowCopyRequest;
import com.rayflow.server.model.response.scheduler.SchedulerDefinitionResponse;
import com.rayflow.server.model.response.scheduler.SchedulerValidationResponse;
import com.rayflow.server.model.response.scheduler.SchedulerVersionResponse;
import com.rayflow.server.model.response.scheduler.SchedulerWorkflowResponse;
import com.rayflow.server.model.vo.PageRequestParams;
import com.rayflow.server.model.vo.PageResponse;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.stereotype.Service;
import org.springframework.beans.BeanUtils;
import org.springframework.transaction.annotation.Isolation;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.util.StringUtils;

import java.time.LocalDateTime;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.HashMap;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Map;
import java.util.Objects;
import java.util.Set;
import java.util.stream.Collectors;

import static com.rayflow.server.model.enums.SchedulerConstants.ALERT_RULE_DEFAULT;
import static com.rayflow.server.model.enums.SchedulerConstants.CONCURRENT_POLICY_SERIAL_RUNS;
import static com.rayflow.server.model.enums.SchedulerConstants.EXECUTION_MODE_TOPOLOGY;
import static com.rayflow.server.model.enums.SchedulerConstants.EXECUTION_STATUS_PENDING;
import static com.rayflow.server.model.enums.SchedulerConstants.EXECUTION_STATUS_RUNNING;
import static com.rayflow.server.model.enums.SchedulerConstants.FAILURE_STRATEGY_BLOCK_ALL;
import static com.rayflow.server.model.enums.SchedulerConstants.WORKFLOW_STATUS_ACTIVE;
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
    private final SchedulerWorkflowNodeMapper nodeMapper;
    private final SchedulerExecutionLogService executionLogService;
    private final ObjectMapper objectMapper;
    private final RayflowCoreProperties coreProperties;
    private final SchedulerCronService schedulerCronService;
    private final UserService userService;
    private final SystemDefaultsService systemDefaultsService;

    public PageResponse<SchedulerWorkflowResponse> listWorkflowResponses(
            PageRequestParams pagination,
            String keyword,
            String status,
            String latestExecutionStatus,
            String failureStrategy,
            String alertBinding,
            Long alertChannelId,
            String sort,
            String order) {
        LambdaQueryWrapper<SchedulerWorkflow> query = baseWorkflowQuery(keyword, status, failureStrategy, alertBinding, alertChannelId);
        if (canPageAtDatabase(latestExecutionStatus, sort)) {
            applyWorkflowOrder(query, sort, order);
            if (pagination.isPaged()) {
                Page<SchedulerWorkflow> page = page(pagination.toPage(), query);
                return PageResponse.fromPage(page, toWorkflowResponses(page.getRecords()));
            }
            return PageResponse.fromList(toWorkflowResponses(list(query)));
        }

        List<SchedulerWorkflowResponse> responses = toWorkflowResponses(list(query))
                .stream()
                .filter(response -> matchesLatestExecutionStatus(response, latestExecutionStatus))
                .sorted(workflowResponseComparator(sort, order))
                .toList();
        return pagination.isPaged()
                ? PageResponse.fromPagedList(responses, pagination.page(), pagination.size())
                : PageResponse.fromList(responses);
    }

    public SchedulerWorkflowResponse toWorkflowResponse(SchedulerWorkflow workflow) {
        WorkflowListSummary summary = loadWorkflowListSummary(List.of(workflow));
        return toWorkflowResponse(workflow, summary);
    }

    private SchedulerWorkflowResponse toWorkflowResponse(SchedulerWorkflow workflow, WorkflowListSummary summary) {
        return SchedulerWorkflowResponse.from(
                workflow,
                summary.nodeCount(workflow.getId()),
                summary.latestVersionName(workflow.getId()),
                summary.latestExecutionStatus(workflow.getId()),
                summary.creatorName(workflow.getCreatedBy())
        );
    }

    private List<SchedulerWorkflowResponse> toWorkflowResponses(List<SchedulerWorkflow> workflows) {
        WorkflowListSummary summary = loadWorkflowListSummary(workflows);
        return workflows.stream()
                .map(workflow -> toWorkflowResponse(workflow, summary))
                .toList();
    }

    private LambdaQueryWrapper<SchedulerWorkflow> baseWorkflowQuery(
            String keyword,
            String status,
            String failureStrategy,
            String alertBinding,
            Long alertChannelId) {
        String normalizedKeyword = trimToNull(keyword);
        return new LambdaQueryWrapper<SchedulerWorkflow>()
                .eq(SchedulerWorkflow::getTenantId, tenantAccessService.requireCurrentTenantId())
                .and(StringUtils.hasText(normalizedKeyword), wrapper -> wrapper
                        .like(SchedulerWorkflow::getWorkflowName, normalizedKeyword)
                        .or()
                        .like(SchedulerWorkflow::getDescription, normalizedKeyword)
                        .or()
                        .like(SchedulerWorkflow::getPeriod, normalizedKeyword)
                        .or()
                        .like(SchedulerWorkflow::getCron, normalizedKeyword)
                        .or()
                        .like(SchedulerWorkflow::getTags, normalizedKeyword))
                .eq(StringUtils.hasText(status), SchedulerWorkflow::getStatus, status)
                .eq(StringUtils.hasText(failureStrategy), SchedulerWorkflow::getFailureStrategy, failureStrategy)
                .eq(alertChannelId != null, SchedulerWorkflow::getAlertChannelId, alertChannelId)
                .isNotNull("bound".equalsIgnoreCase(trimToNull(alertBinding)), SchedulerWorkflow::getAlertChannelId)
                .isNull("unbound".equalsIgnoreCase(trimToNull(alertBinding)), SchedulerWorkflow::getAlertChannelId);
    }

    private boolean canPageAtDatabase(String latestExecutionStatus, String sort) {
        return !StringUtils.hasText(trimToNull(latestExecutionStatus))
                && !"nodeCount".equals(defaultString(sort, "lastRunTime"));
    }

    private void applyWorkflowOrder(LambdaQueryWrapper<SchedulerWorkflow> query, String sort, String order) {
        boolean ascending = "asc".equalsIgnoreCase(trimToNull(order));
        switch (defaultString(sort, "lastRunTime")) {
            case "name", "workflowName" -> query.orderBy(true, ascending, SchedulerWorkflow::getWorkflowName);
            case "schedule" -> query
                    .orderBy(true, ascending, SchedulerWorkflow::getPeriod)
                    .orderBy(true, ascending, SchedulerWorkflow::getCron);
            case "lastRunTime" -> query.orderBy(true, ascending, SchedulerWorkflow::getLastRunTime);
            default -> {
                query.orderBy(true, ascending, SchedulerWorkflow::getId);
                return;
            }
        }
        query.orderByDesc(SchedulerWorkflow::getId);
    }

    private boolean matchesLatestExecutionStatus(SchedulerWorkflowResponse response, String latestExecutionStatus) {
        String expected = trimToNull(latestExecutionStatus);
        if (!StringUtils.hasText(expected)) {
            return true;
        }
        String actual = StringUtils.hasText(response.getLatestExecutionStatus()) ? response.getLatestExecutionStatus() : "UNKNOWN";
        return expected.equalsIgnoreCase(actual);
    }

    private Comparator<SchedulerWorkflowResponse> workflowResponseComparator(String sort, String order) {
        boolean ascending = "asc".equalsIgnoreCase(trimToNull(order));
        Comparator<SchedulerWorkflowResponse> comparator = switch (defaultString(sort, "lastRunTime")) {
            case "name", "workflowName" -> (left, right) -> compareText(left.getWorkflowName(), right.getWorkflowName(), ascending);
            case "schedule" -> (left, right) -> compareText(scheduleSortValue(left), scheduleSortValue(right), ascending);
            case "nodeCount" -> (left, right) -> compareNullable(left.getNodeCount(), right.getNodeCount(), ascending);
            case "lastRunTime" -> (left, right) -> compareNullable(left.getLastRunTime(), right.getLastRunTime(), ascending);
            default -> (left, right) -> compareNullable(left.getId(), right.getId(), ascending);
        };
        return comparator.thenComparing(
                SchedulerWorkflowResponse::getId,
                Comparator.nullsLast(Comparator.reverseOrder())
        );
    }

    private String scheduleSortValue(SchedulerWorkflowResponse response) {
        return StringUtils.hasText(response.getPeriod()) ? response.getPeriod() : response.getCron();
    }

    private static int compareText(String left, String right, boolean ascending) {
        if (left == null && right == null) {
            return 0;
        }
        if (left == null) {
            return 1;
        }
        if (right == null) {
            return -1;
        }
        int result = String.CASE_INSENSITIVE_ORDER.compare(left, right);
        return ascending ? result : -result;
    }

    private static <T extends Comparable<? super T>> int compareNullable(T left, T right, boolean ascending) {
        if (left == null && right == null) {
            return 0;
        }
        if (left == null) {
            return 1;
        }
        if (right == null) {
            return -1;
        }
        int result = left.compareTo(right);
        return ascending ? result : -result;
    }

    @Transactional
    public SchedulerWorkflowResponse createWorkflow(SchedulerWorkflowRequest request) {
        Long tenantId = tenantAccessService.requireCurrentTenantId();
        if (WORKFLOW_STATUS_ACTIVE.equals(request.getStatus())) {
            throw new BusinessException(ResultCode.BAD_REQUEST.getCode(), "工作流尚未发布版本，新建时不能直接启用");
        }
        validateUniqueName(request.getWorkflowName(), tenantId, null);
        SchedulerWorkflow workflow = new SchedulerWorkflow();
        applyWorkflowRequest(workflow, request);
        workflow.setTenantId(tenantId);
        workflow.setCreatedBy(tenantAccessService.requireCurrentUser().getId());
        save(workflow);
        return toWorkflowResponse(workflow);
    }

    @Transactional(isolation = Isolation.REPEATABLE_READ)
    public SchedulerWorkflowResponse copyWorkflow(Long id, SchedulerWorkflowCopyRequest request) {
        // Copy the saved draft and its settings from one consistent snapshot in the current workspace.
        SchedulerWorkflow source = getRequired(id);
        validateUniqueName(request.getWorkflowName(), source.getTenantId(), null);
        SchedulerWorkflow copy = new SchedulerWorkflow();
        BeanUtils.copyProperties(source, copy, "id", "createdAt", "updatedAt", "deleted",
                "createdBy", "lastRunTime", "nextRunTime", "status");
        copy.setWorkflowName(request.getWorkflowName().trim());
        if (request.getDescription() != null) copy.setDescription(request.getDescription());
        copy.setStatus(WORKFLOW_STATUS_PAUSED);
        copy.setCreatedBy(tenantAccessService.requireCurrentUser().getId());
        save(copy);
        definitionService.copyDefinition(source, copy);
        // Versions, executions and logs belong to the source and are never copied.
        return toWorkflowResponse(copy);
    }

    @Transactional
    public SchedulerWorkflowResponse updateWorkflow(Long id, SchedulerWorkflowRequest request) {
        SchedulerWorkflow workflow = getRequired(id);
        if (WORKFLOW_STATUS_ACTIVE.equals(request.getStatus())
                && latestVersion(workflow.getId()) == null) {
            throw new BusinessException(ResultCode.BAD_REQUEST.getCode(), "工作流尚未发布版本，请先发布后再启用");
        }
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

    public SchedulerWorkflow getRequiredForTenant(Long id, Long tenantId) {
        SchedulerWorkflow workflow = lambdaQuery()
                .eq(SchedulerWorkflow::getId, id)
                .eq(SchedulerWorkflow::getTenantId, tenantId)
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
        int nodeCount = definitionService.countNodes(workflowId);
        if (!Boolean.TRUE.equals(validation.getValid()) || nodeCount == 0) {
            List<String> errors = new ArrayList<>(validation.getErrors());
            if (nodeCount == 0) {
                errors.add("工作流没有节点，不能发布版本");
            }
            throw new BusinessException(ResultCode.BAD_REQUEST.getCode(), String.join("; ", errors));
        }
        definitionService.assertPublishableCurrentDefinition(workflowId, workflow.getTenantId());

        return createVersion(workflow, remark);
    }

    @Transactional
    public SchedulerVersionResponse rollbackVersion(Long workflowId, Long versionId) {
        SchedulerWorkflow workflow = getRequired(workflowId);
        assertNoRunningExecution(workflow, "工作流正在运行中，不能回滚发布版本");
        SchedulerWorkflowVersion sourceVersion = versionMapper.selectOne(
                new LambdaQueryWrapper<SchedulerWorkflowVersion>()
                        .eq(SchedulerWorkflowVersion::getId, versionId)
                        .eq(SchedulerWorkflowVersion::getWorkflowId, workflowId)
                        .eq(SchedulerWorkflowVersion::getTenantId, workflow.getTenantId())
                        .last("LIMIT 1"));
        if (sourceVersion == null) {
            throw new BusinessException(ResultCode.NOT_FOUND.getCode(), "工作流历史版本不存在或已被清理");
        }

        ParsedWorkflowSnapshot parsedSnapshot = readSnapshot(sourceVersion);
        SchedulerDefinitionResponse snapshot = parsedSnapshot.definition();
        SchedulerDefinitionRequest definitionRequest = definitionService.toDefinitionRequest(snapshot);
        SchedulerValidationResponse validation = definitionService.validateDefinition(definitionRequest);
        if (!Boolean.TRUE.equals(validation.getValid()) || definitionRequest.getNodes() == null
                || definitionRequest.getNodes().isEmpty()) {
            List<String> errors = new ArrayList<>(validation.getErrors());
            if (definitionRequest.getNodes() == null || definitionRequest.getNodes().isEmpty()) {
                errors.add("历史版本没有节点，不能回滚");
            }
            throw new BusinessException(ResultCode.BAD_REQUEST.getCode(), String.join("; ", errors));
        }

        applyWorkflowSnapshot(workflow, snapshot.getWorkflow(), parsedSnapshot.workflowNode());
        validateUniqueName(workflow.getWorkflowName(), workflow.getTenantId(), workflow.getId());
        updateById(workflow);
        SchedulerWorkflowResponse restoredWorkflowResponse = SchedulerWorkflowResponse.from(
                workflow,
                definitionRequest.getNodes().size(),
                sourceVersion.getVersionName(),
                null);
        definitionService.updateDefinition(workflow, restoredWorkflowResponse, definitionRequest);
        definitionService.assertPublishableCurrentDefinition(workflowId, workflow.getTenantId());
        return createVersion(workflow, "回滚自 " + sourceVersion.getVersionName());
    }

    public List<SchedulerVersionResponse> listVersions(Long workflowId) {
        SchedulerWorkflow workflow = getRequired(workflowId);
        int retention = systemDefaultsService.workflowVersionRetention(workflow.getTenantId());
        Set<Long> activeVersionIds = activeVersionIds(workflowId, workflow.getTenantId());
        List<SchedulerWorkflowVersion> versions = new ArrayList<>(versionMapper.selectList(new LambdaQueryWrapper<SchedulerWorkflowVersion>()
                .eq(SchedulerWorkflowVersion::getWorkflowId, workflowId)
                .eq(SchedulerWorkflowVersion::getTenantId, workflow.getTenantId())
                .orderByDesc(SchedulerWorkflowVersion::getVersionNo)
                .last("LIMIT " + Math.max(1, retention))));
        Set<Long> missingActiveVersionIds = new LinkedHashSet<>(activeVersionIds);
        versions.stream().map(SchedulerWorkflowVersion::getId).forEach(missingActiveVersionIds::remove);
        if (!missingActiveVersionIds.isEmpty()) {
            List<SchedulerWorkflowVersion> activeVersions = versionMapper.selectList(new LambdaQueryWrapper<SchedulerWorkflowVersion>()
                    .in(SchedulerWorkflowVersion::getId, missingActiveVersionIds)
                    .eq(SchedulerWorkflowVersion::getWorkflowId, workflowId)
                    .eq(SchedulerWorkflowVersion::getTenantId, workflow.getTenantId()));
            versions.addAll(activeVersions);
            versions.sort(Comparator.comparing(SchedulerWorkflowVersion::getVersionNo).reversed());
        }
        Map<Long, String> creatorNames = userDisplayNames(versions.stream()
                .map(SchedulerWorkflowVersion::getCreatedBy)
                .filter(Objects::nonNull)
                .collect(Collectors.toSet()));
        return versions
                .stream()
                .map(version -> SchedulerVersionResponse.from(
                        version,
                        creatorNames.get(version.getCreatedBy()),
                        activeVersionIds.contains(version.getId())))
                .toList();
    }

    private Set<Long> activeVersionIds(Long workflowId, Long tenantId) {
        return executionMapper.selectList(new LambdaQueryWrapper<SchedulerExecution>()
                .select(SchedulerExecution::getVersionId)
                .eq(SchedulerExecution::getWorkflowId, workflowId)
                .eq(SchedulerExecution::getTenantId, tenantId)
                .in(SchedulerExecution::getStatus, EXECUTION_STATUS_PENDING, EXECUTION_STATUS_RUNNING)
                .isNotNull(SchedulerExecution::getVersionId))
                .stream()
                .map(SchedulerExecution::getVersionId)
                .filter(Objects::nonNull)
                .collect(Collectors.toCollection(LinkedHashSet::new));
    }

    void pruneWorkflowVersions(Long workflowId, Long tenantId, int retention) {
        List<SchedulerWorkflowVersion> recentVersions = versionMapper.selectList(
                new LambdaQueryWrapper<SchedulerWorkflowVersion>()
                        .select(SchedulerWorkflowVersion::getId)
                        .eq(SchedulerWorkflowVersion::getWorkflowId, workflowId)
                        .eq(SchedulerWorkflowVersion::getTenantId, tenantId)
                        .orderByDesc(SchedulerWorkflowVersion::getVersionNo)
                        .last("LIMIT " + Math.max(1, retention)));
        Set<Long> retainedIds = retainedWorkflowVersionIds(
                recentVersions, activeVersionIds(workflowId, tenantId));
        LambdaQueryWrapper<SchedulerWorkflowVersion> query = new LambdaQueryWrapper<SchedulerWorkflowVersion>()
                .eq(SchedulerWorkflowVersion::getWorkflowId, workflowId)
                .eq(SchedulerWorkflowVersion::getTenantId, tenantId);
        if (!retainedIds.isEmpty()) {
            query.notIn(SchedulerWorkflowVersion::getId, retainedIds);
        }
        List<Long> prunedVersionIds = versionMapper.selectList(query.clone()
                        .select(SchedulerWorkflowVersion::getId))
                .stream()
                .map(SchedulerWorkflowVersion::getId)
                .toList();
        versionMapper.delete(query);
        if (!prunedVersionIds.isEmpty()) {
            versionMapper.hardDeleteUnreferencedVersions(workflowId, tenantId, prunedVersionIds);
        }
        versionMapper.hardDeleteExpiredUnreferencedVersions(workflowId, tenantId);
    }

    static Set<Long> retainedWorkflowVersionIds(
            List<SchedulerWorkflowVersion> recentVersions,
            Set<Long> activeVersionIds) {
        Set<Long> retainedIds = recentVersions.stream()
                .map(SchedulerWorkflowVersion::getId)
                .filter(Objects::nonNull)
                .collect(Collectors.toCollection(LinkedHashSet::new));
        if (activeVersionIds != null) {
            retainedIds.addAll(activeVersionIds);
        }
        return retainedIds;
    }

    private void assertNoRunningExecution(SchedulerWorkflow workflow) {
        assertNoRunningExecution(workflow, "工作流正在运行中，不能删除");
    }

    private void assertNoRunningExecution(SchedulerWorkflow workflow, String message) {
        Long activeCount = countActiveExecutions(workflow);
        if (activeCount != null && activeCount > 0) {
            throw new BusinessException(ResultCode.BAD_REQUEST.getCode(), message);
        }
    }

    private Long countActiveExecutions(SchedulerWorkflow workflow) {
        return executionMapper.selectCount(new LambdaQueryWrapper<SchedulerExecution>()
                .eq(SchedulerExecution::getWorkflowId, workflow.getId())
                .eq(SchedulerExecution::getTenantId, workflow.getTenantId())
                .in(SchedulerExecution::getStatus, EXECUTION_STATUS_PENDING, EXECUTION_STATUS_RUNNING));
    }

    private void applyWorkflowRequest(SchedulerWorkflow workflow, SchedulerWorkflowRequest request) {
        workflow.setWorkflowName(request.getWorkflowName().trim());
        workflow.setDescription(request.getDescription());
        if (request.getTags() != null || workflow.getTags() == null) {
            workflow.setTags(defaultString(request.getTags(), "").trim());
        }
        workflow.setCron(trimToNull(request.getCron()));
        workflow.setPeriod(trimToNull(request.getPeriod()));
        workflow.setTimezone(defaultString(request.getTimezone(), coreProperties.timezone()));
        workflow.setStatus(defaultString(request.getStatus(), WORKFLOW_STATUS_PAUSED));
        workflow.setExecutionMode(defaultString(request.getExecutionMode(), EXECUTION_MODE_TOPOLOGY));
        workflow.setFailureStrategy(defaultString(request.getFailureStrategy(), FAILURE_STRATEGY_BLOCK_ALL));
        workflow.setConcurrentPolicy(defaultString(request.getConcurrentPolicy(), CONCURRENT_POLICY_SERIAL_RUNS));
        workflow.setAlertChannelId(request.getAlertChannelId());
        workflow.setAlertRule(defaultString(request.getAlertRule(), ALERT_RULE_DEFAULT));
        workflow.setNextRunTime(nextRunTime(workflow));
    }

    private LocalDateTime nextRunTime(SchedulerWorkflow workflow) {
        if (!WORKFLOW_STATUS_ACTIVE.equals(workflow.getStatus()) || !StringUtils.hasText(workflow.getCron())) {
            return null;
        }
        return schedulerCronService.nextRunTime(workflow.getCron(), LocalDateTime.now(), workflow.getTimezone());
    }

    private void validateUniqueName(String name, Long tenantId, Long currentId) {
        Long count = baseMapper.selectCount(new LambdaQueryWrapper<SchedulerWorkflow>()
                .eq(SchedulerWorkflow::getTenantId, tenantId)
                .eq(SchedulerWorkflow::getWorkflowName, name.trim())
                .ne(currentId != null, SchedulerWorkflow::getId, currentId));
        if (count != null && count > 0) {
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

    private SchedulerWorkflowVersion latestVersion(Long workflowId) {
        return versionMapper.selectOne(new LambdaQueryWrapper<SchedulerWorkflowVersion>()
                .eq(SchedulerWorkflowVersion::getWorkflowId, workflowId)
                .eq(SchedulerWorkflowVersion::getTenantId, tenantAccessService.requireCurrentTenantId())
                .orderByDesc(SchedulerWorkflowVersion::getVersionNo)
                .last("LIMIT 1"));
    }

    private WorkflowListSummary loadWorkflowListSummary(List<SchedulerWorkflow> workflows) {
        if (workflows.isEmpty()) {
            return WorkflowListSummary.empty();
        }
        Long tenantId = tenantAccessService.requireCurrentTenantId();
        List<Long> workflowIds = workflows.stream().map(SchedulerWorkflow::getId).toList();
        return new WorkflowListSummary(
                loadNodeCounts(workflowIds, tenantId),
                loadLatestVersionNames(workflowIds, tenantId),
                loadLatestExecutionStatuses(workflowIds, tenantId),
                userDisplayNames(workflows.stream()
                        .map(SchedulerWorkflow::getCreatedBy)
                        .filter(Objects::nonNull)
                        .collect(Collectors.toSet()))
        );
    }

    private Map<Long, Integer> loadNodeCounts(List<Long> workflowIds, Long tenantId) {
        Map<Long, Integer> counts = new HashMap<>();
        nodeMapper.selectList(new LambdaQueryWrapper<SchedulerWorkflowNode>()
                        .select(SchedulerWorkflowNode::getWorkflowId)
                        .in(SchedulerWorkflowNode::getWorkflowId, workflowIds)
                        .eq(SchedulerWorkflowNode::getTenantId, tenantId))
                .forEach(node -> counts.merge(node.getWorkflowId(), 1, Integer::sum));
        return counts;
    }

    private Map<Long, String> loadLatestVersionNames(List<Long> workflowIds, Long tenantId) {
        Map<Long, String> latestVersions = new HashMap<>();
        versionMapper.selectList(new LambdaQueryWrapper<SchedulerWorkflowVersion>()
                        .select(
                                SchedulerWorkflowVersion::getWorkflowId,
                                SchedulerWorkflowVersion::getVersionName,
                                SchedulerWorkflowVersion::getVersionNo)
                        .in(SchedulerWorkflowVersion::getWorkflowId, workflowIds)
                        .eq(SchedulerWorkflowVersion::getTenantId, tenantId)
                        .orderByDesc(SchedulerWorkflowVersion::getVersionNo))
                .forEach(version -> latestVersions.putIfAbsent(version.getWorkflowId(), version.getVersionName()));
        return latestVersions;
    }

    private Map<Long, String> loadLatestExecutionStatuses(List<Long> workflowIds, Long tenantId) {
        Map<Long, String> latestStatuses = new HashMap<>();
        executionMapper.selectList(new LambdaQueryWrapper<SchedulerExecution>()
                        .select(
                                SchedulerExecution::getWorkflowId,
                                SchedulerExecution::getStatus,
                                SchedulerExecution::getId)
                        .in(SchedulerExecution::getWorkflowId, workflowIds)
                        .eq(SchedulerExecution::getTenantId, tenantId)
                        .orderByDesc(SchedulerExecution::getId))
                .forEach(execution -> latestStatuses.putIfAbsent(execution.getWorkflowId(), execution.getStatus()));
        return latestStatuses;
    }

    private String creatorName(Long userId) {
        if (userId == null) {
            return null;
        }
        return userDisplayNames(Set.of(userId)).get(userId);
    }

    private Map<Long, String> userDisplayNames(Set<Long> userIds) {
        if (userIds.isEmpty()) {
            return Map.of();
        }
        return userService.listByIds(userIds).stream()
                .collect(Collectors.toMap(User::getId, SchedulerWorkflowService::displayName, (left, right) -> left));
    }

    private static String displayName(User user) {
        return StringUtils.hasText(user.getNickname()) ? user.getNickname() : user.getUsername();
    }

    private record WorkflowListSummary(
            Map<Long, Integer> nodeCounts,
            Map<Long, String> latestVersionNames,
            Map<Long, String> latestExecutionStatuses,
            Map<Long, String> creatorNames) {

        static WorkflowListSummary empty() {
            return new WorkflowListSummary(Map.of(), Map.of(), Map.of(), Map.of());
        }

        int nodeCount(Long workflowId) {
            return nodeCounts.getOrDefault(workflowId, 0);
        }

        String latestVersionName(Long workflowId) {
            return latestVersionNames.get(workflowId);
        }

        String latestExecutionStatus(Long workflowId) {
            return latestExecutionStatuses.get(workflowId);
        }

        String creatorName(Long userId) {
            return creatorNames.get(userId);
        }
    }

    private Integer nextVersionNo(Long workflowId) {
        SchedulerWorkflowVersion version = latestVersion(workflowId);
        return version == null ? 1 : version.getVersionNo() + 1;
    }

    private SchedulerVersionResponse createVersion(SchedulerWorkflow workflow, String remark) {
        Integer nextVersionNo = nextVersionNo(workflow.getId());
        SchedulerWorkflowVersion version = new SchedulerWorkflowVersion();
        version.setWorkflowId(workflow.getId());
        version.setVersionNo(nextVersionNo);
        version.setVersionName("V" + nextVersionNo);
        SchedulerWorkflowResponse workflowResponse = toWorkflowResponse(workflow);
        workflowResponse.setLatestVersion(version.getVersionName());
        version.setSnapshotJson(writeSnapshot(definitionService.buildDefinitionResponse(workflow, workflowResponse)));
        version.setRemark(StringUtils.hasText(remark) ? remark.trim() : "发布工作流版本 " + version.getVersionName());
        version.setTenantId(workflow.getTenantId());
        version.setCreatedBy(tenantAccessService.requireCurrentUser().getId());
        versionMapper.insert(version);
        pruneWorkflowVersions(workflow.getId(), workflow.getTenantId(),
                systemDefaultsService.workflowVersionRetention(workflow.getTenantId()));
        return SchedulerVersionResponse.from(version, creatorName(version.getCreatedBy()));
    }

    private ParsedWorkflowSnapshot readSnapshot(SchedulerWorkflowVersion version) {
        if (version == null || !StringUtils.hasText(version.getSnapshotJson())) {
            throw new BusinessException(ResultCode.BAD_REQUEST.getCode(), "工作流历史版本快照为空，不能回滚");
        }
        try {
            JsonNode root = objectMapper.readTree(version.getSnapshotJson());
            SchedulerDefinitionResponse definition = objectMapper.treeToValue(root, SchedulerDefinitionResponse.class);
            return new ParsedWorkflowSnapshot(definition, root.path("workflow"));
        } catch (JsonProcessingException e) {
            throw new BusinessException(ResultCode.BAD_REQUEST.getCode(), "工作流历史版本快照解析失败");
        }
    }

    private void applyWorkflowSnapshot(
            SchedulerWorkflow workflow,
            SchedulerWorkflowResponse snapshot,
            JsonNode workflowNode) {
        if (snapshot == null || workflowNode == null || !workflowNode.isObject()) {
            throw new BusinessException(ResultCode.BAD_REQUEST.getCode(), "工作流历史版本缺少工作流配置，不能回滚");
        }
        workflow.setWorkflowName(snapshotValue(workflowNode, "workflowName", snapshot.getWorkflowName(), workflow.getWorkflowName()));
        if (workflowNode.has("description")) {
            workflow.setDescription(snapshot.getDescription());
        }
        if (workflowNode.has("cron")) {
            workflow.setCron(trimToNull(snapshot.getCron()));
        }
        if (workflowNode.has("period")) {
            workflow.setPeriod(trimToNull(snapshot.getPeriod()));
        }
        if (workflowNode.has("timezone")) {
            workflow.setTimezone(defaultString(snapshot.getTimezone(), coreProperties.timezone()));
        }
        if (workflowNode.has("status")) {
            workflow.setStatus(defaultString(snapshot.getStatus(), WORKFLOW_STATUS_PAUSED));
        }
        if (workflowNode.has("executionMode")) {
            workflow.setExecutionMode(defaultString(snapshot.getExecutionMode(), EXECUTION_MODE_TOPOLOGY));
        }
        if (workflowNode.has("failureStrategy")) {
            workflow.setFailureStrategy(defaultString(snapshot.getFailureStrategy(), FAILURE_STRATEGY_BLOCK_ALL));
        }
        if (workflowNode.has("concurrentPolicy")) {
            workflow.setConcurrentPolicy(defaultString(snapshot.getConcurrentPolicy(), CONCURRENT_POLICY_SERIAL_RUNS));
        }
        if (workflowNode.has("alertChannelId")) {
            workflow.setAlertChannelId(snapshot.getAlertChannelId());
        }
        if (workflowNode.has("alertRule")) {
            workflow.setAlertRule(defaultString(snapshot.getAlertRule(), ALERT_RULE_DEFAULT));
        }
        workflow.setNextRunTime(nextRunTime(workflow));
    }

    private static String snapshotValue(JsonNode node, String field, String value, String fallback) {
        return node.has(field) && StringUtils.hasText(value) ? value.trim() : fallback;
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

    private record ParsedWorkflowSnapshot(
            SchedulerDefinitionResponse definition,
            JsonNode workflowNode) {
    }

}
