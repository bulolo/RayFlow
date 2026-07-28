package com.rayflow.server.service;

import com.baomidou.mybatisplus.core.conditions.query.LambdaQueryWrapper;
import com.rayflow.server.mapper.SchedulerWorkflowMapper;
import com.rayflow.server.model.entity.SchedulerWorkflow;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Service;
import org.springframework.util.StringUtils;

import java.time.LocalDateTime;
import java.util.List;

import static com.rayflow.server.model.enums.SchedulerConstants.WORKFLOW_STATUS_ACTIVE;

@Slf4j
@Service
@RequiredArgsConstructor
public class SchedulerWorkflowTriggerService {

    private final SchedulerWorkflowMapper workflowMapper;
    private final SchedulerWorkflowExecutionService executionService;
    private final SchedulerCronService cronService;
    private final EditionService editionService;

    @Scheduled(fixedDelayString = "${rayflow.scheduler.trigger-fixed-delay-ms:30000}")
    public void triggerDueWorkflows() {
        if (!editionService.hasFeature("advanced_scheduler")) {
            return;
        }
        LocalDateTime now = LocalDateTime.now();
        initializeMissingNextRunTimes(now);
        List<SchedulerWorkflow> dueWorkflows = workflowMapper.selectList(new LambdaQueryWrapper<SchedulerWorkflow>()
                .eq(SchedulerWorkflow::getStatus, WORKFLOW_STATUS_ACTIVE)
                .isNotNull(SchedulerWorkflow::getCron)
                .le(SchedulerWorkflow::getNextRunTime, now)
                .orderByAsc(SchedulerWorkflow::getNextRunTime)
                .last("LIMIT 20"));
        for (SchedulerWorkflow workflow : dueWorkflows) {
            try {
                executionService.runWorkflowBySchedule(workflow, workflow.getNextRunTime());
            } catch (RuntimeException ex) {
                try {
                    executionService.recordScheduleTriggerFailure(workflow, workflow.getNextRunTime(), ex.getMessage());
                } catch (RuntimeException recordEx) {
                    log.warn("Failed to record scheduled workflow trigger failure: workflowId={}, error={}",
                            workflow.getId(), recordEx.getMessage());
                }
                log.warn("Failed to trigger scheduled workflow: workflowId={}, error={}", workflow.getId(), ex.getMessage());
            }
        }
    }

    private void initializeMissingNextRunTimes(LocalDateTime now) {
        List<SchedulerWorkflow> workflows = workflowMapper.selectList(new LambdaQueryWrapper<SchedulerWorkflow>()
                .eq(SchedulerWorkflow::getStatus, WORKFLOW_STATUS_ACTIVE)
                .isNotNull(SchedulerWorkflow::getCron)
                .isNull(SchedulerWorkflow::getNextRunTime)
                .last("LIMIT 100"));
        for (SchedulerWorkflow workflow : workflows) {
            try {
                workflow.setNextRunTime(nextRunTime(workflow, now));
                workflowMapper.updateById(workflow);
            } catch (RuntimeException ex) {
                log.warn("Failed to initialize scheduled workflow next run time: workflowId={}, error={}", workflow.getId(), ex.getMessage());
            }
        }
    }

    private LocalDateTime nextRunTime(SchedulerWorkflow workflow, LocalDateTime baseTime) {
        return StringUtils.hasText(workflow.getCron()) ? cronService.nextRunTime(workflow.getCron(), baseTime, workflow.getTimezone()) : null;
    }
}
