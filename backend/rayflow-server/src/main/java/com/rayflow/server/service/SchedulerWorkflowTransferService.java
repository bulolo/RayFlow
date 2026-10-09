package com.rayflow.server.service;

import com.baomidou.mybatisplus.core.toolkit.Wrappers;
import com.rayflow.common.exception.BusinessException;
import com.rayflow.server.mapper.*;
import com.rayflow.server.model.entity.*;
import com.rayflow.server.model.request.scheduler.*;
import com.rayflow.server.model.response.scheduler.*;
import lombok.RequiredArgsConstructor;
import org.springframework.beans.BeanUtils;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.transaction.annotation.Isolation;
import java.util.*;
import java.util.stream.Collectors;

@Service
@RequiredArgsConstructor
public class SchedulerWorkflowTransferService {
    private final SchedulerDefinitionValidator definitionValidator;
    private final SchedulerWorkflowService workflows;
    private final SchedulerWorkflowDefinitionService definitions;
    private final TenantAccessService access;
    private final JobMapper jobs;
    private final NotificationChannelMapper channels;
    private final SchedulerWorkflowMapper workflowMapper;
    private final NotificationChannelService channelService;

    @Transactional(readOnly = true, isolation = Isolation.REPEATABLE_READ)
    public SchedulerWorkflowBundle exportWorkflow(Long id) {
        var source = workflows.getRequired(id);
        var definition = workflows.getDefinition(id);
        var bundle = new SchedulerWorkflowBundle();
        bundle.setFormat("rayflow-scheduler-workflow");
        bundle.setFormatVersion(1);
        var settings = new SchedulerWorkflowRequest();
        BeanUtils.copyProperties(source, settings);
        settings.setStatus("PAUSED");
        settings.setAlertChannelId(null);
        bundle.setWorkflow(settings);
        var request = definitions.toDefinitionRequest(definition);
        request.getNodes().forEach(node -> {
            node.setJobId(null);
            if ("STARROCKS_SQL".equals(node.getNodeType())) {
                node.setStarRocksConnectionId(null);
                node.setSql(null);
                node.setExecutionMode(null);
                node.setResultAssertions(null);
                node.setAssertionLogic(null);
            }
        });
        bundle.setDefinition(request);
        bundle.setBindings(definition.getNodes().stream().map(node -> {
            if (node.getJobName() == null || node.getJobType() == null) {
                throw new BusinessException("节点 " + node.getNodeKey() + " 缺少作业信息，请重新绑定后导出");
            }
            var binding = new SchedulerWorkflowBundle.Binding();
            binding.setNodeKey(node.getNodeKey());
            binding.setJobName(node.getJobName());
            binding.setJobType(node.getJobType());
            binding.setRuntimeMode(node.getJobRuntimeMode());
            return binding;
        }).toList());
        if (source.getAlertChannelId() != null) {
            var channel = channelService.getRequired(source.getAlertChannelId());
            var ref = new SchedulerWorkflowBundle.ChannelReference();
            ref.setName(channel.getName());
            ref.setType(channel.getType());
            bundle.setAlertChannel(ref);
        }
        return bundle;
    }

    public SchedulerWorkflowImportPreview preview(SchedulerWorkflowBundle bundle) {
        validateBundle(bundle);
        Long tenant = access.requireCurrentTenantId();
        var result = new SchedulerWorkflowImportPreview();
        result.setJobs(jobs.selectList(Wrappers.<Job>lambdaQuery()
                .select(Job::getId, Job::getJobName, Job::getJobType, Job::getRuntimeMode)
                .eq(Job::getTenantId, tenant).orderByAsc(Job::getJobName)).stream()
                .map(j -> new SchedulerWorkflowImportPreview.JobOption(j.getId(), j.getJobName(), j.getJobType(), j.getRuntimeMode())).toList());
        result.setChannels(channels.selectList(Wrappers.<NotificationChannel>lambdaQuery()
                .select(NotificationChannel::getId, NotificationChannel::getName, NotificationChannel::getType)
                .eq(NotificationChannel::getTenantId, tenant).orderByAsc(NotificationChannel::getName)).stream()
                .map(c -> new SchedulerWorkflowImportPreview.ChannelOption(c.getId(), c.getName(), c.getType())).toList());
        result.setNameConflict(workflowMapper.selectCount(Wrappers.<SchedulerWorkflow>lambdaQuery()
                .eq(SchedulerWorkflow::getTenantId, tenant)
                .eq(SchedulerWorkflow::getWorkflowName, bundle.getWorkflow().getWorkflowName().trim())) > 0);
        return result;
    }

    @Transactional(rollbackFor = Exception.class)
    public SchedulerWorkflowResponse importWorkflow(SchedulerWorkflowImportRequest request) {
        var bundle = request.getBundle();
        validateBundle(bundle);
        Long tenant = access.requireCurrentTenantId();
        var jobKeys = bundle.getBindings().stream().map(SchedulerWorkflowBundle.Binding::getNodeKey).collect(Collectors.toSet());
        var jobMappings = request.getJobMappings() == null ? Map.<String, Long>of() : request.getJobMappings();
        if (!jobMappings.keySet().equals(jobKeys)) throw new BusinessException("请为每个作业节点选择目标作业");
        var bindings = bundle.getBindings().stream().collect(Collectors.toMap(SchedulerWorkflowBundle.Binding::getNodeKey, b -> b));
        var targetIds = jobMappings.values();
        if (targetIds.stream().anyMatch(id -> id == null || id <= 0)) throw new BusinessException("请选择有效的目标作业");
        Map<Long, Job> targetJobs = targetIds.isEmpty() ? Map.of() : jobs.selectList(Wrappers.<Job>lambdaQuery()
                .select(Job::getId, Job::getJobType, Job::getRuntimeMode)
                .eq(Job::getTenantId, tenant).in(Job::getId, new HashSet<>(targetIds))).stream()
                .collect(Collectors.toMap(Job::getId, job -> job));
        var definition = bundle.getDefinition();
        for (var node : definition.getNodes()) {
            var binding = bindings.get(node.getNodeKey());
            var target = targetJobs.get(jobMappings.get(node.getNodeKey()));
            if (target == null) throw new BusinessException("目标作业不存在或不属于当前工作空间");
            if (!Objects.equals(target.getJobType(), binding.getJobType()) ||
                    (binding.getRuntimeMode() != null && !Objects.equals(target.getRuntimeMode(), binding.getRuntimeMode()))) {
                throw new BusinessException("节点 " + node.getNodeKey() + " 的作业类型或运行模式不匹配");
            }
            node.setJobId(target.getId());
        }
        var settings = new SchedulerWorkflowRequest();
        BeanUtils.copyProperties(bundle.getWorkflow(), settings);
        settings.setWorkflowName(request.getWorkflowName().trim());
        settings.setStatus("PAUSED");
        settings.setAlertChannelId(null);
        if (bundle.getAlertChannel() != null && !request.isOmitAlertChannel()) {
            if (request.getAlertChannelId() == null) throw new BusinessException("请选择目标告警渠道，或明确选择不绑定");
            var target = channelService.getRequired(request.getAlertChannelId());
            if (!Objects.equals(target.getType(), bundle.getAlertChannel().getType())) throw new BusinessException("告警渠道类型不匹配");
            settings.setAlertChannelId(target.getId());
        }
        var created = workflows.createWorkflow(settings);
        workflows.updateDefinition(created.getId(), definition);
        return workflows.toWorkflowResponse(workflows.getRequired(created.getId()));
    }

    private void validateBundle(SchedulerWorkflowBundle bundle) {
        var definition = bundle.getDefinition();
        if (definition.getNodes() == null || definition.getEdges() == null || definition.getVariables() == null ||
                definition.getNodes().size() > 500 || definition.getEdges().size() > 5000 || definition.getVariables().size() > 500 ||
                definition.getNodes().stream().anyMatch(Objects::isNull) || definition.getEdges().stream().anyMatch(Objects::isNull) ||
                definition.getVariables().stream().anyMatch(Objects::isNull) || bundle.getBindings().stream().anyMatch(Objects::isNull)) {
            throw new BusinessException("工作流内容为空或超过导入数量限制");
        }
        var bindings = new HashMap<String, SchedulerWorkflowBundle.Binding>();
        for (var binding : bundle.getBindings()) {
            if (bindings.put(binding.getNodeKey(), binding) != null) throw new BusinessException("重复的节点绑定");
        }
        var keys = new HashSet<String>();
        for (var node : definition.getNodes()) {
            var binding = bindings.get(node.getNodeKey());
            if (!keys.add(node.getNodeKey()) || binding == null ||
                    ("STARROCKS_SQL".equals(node.getNodeType()) != "STARROCKS_SQL".equals(binding.getJobType())) ||
                    ("SHELL".equals(node.getNodeType()) != "SHELL".equals(binding.getJobType())) ||
                    ("FLINK".equals(node.getNodeType()) && "STARROCKS_SQL".equals(binding.getJobType()))) {
                throw new BusinessException("节点与作业绑定不一致");
            }
        }
        if (!keys.equals(bindings.keySet())) throw new BusinessException("存在多余的作业绑定");
        var validation = definitionValidator.validateStructure(definition);
        if (!Boolean.TRUE.equals(validation.getValid())) {
            throw new BusinessException(String.join("; ", validation.getErrors()));
        }
    }
}
