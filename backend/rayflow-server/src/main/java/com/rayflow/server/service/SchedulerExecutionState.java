package com.rayflow.server.service;

import com.baomidou.mybatisplus.core.conditions.update.LambdaUpdateWrapper;
import com.rayflow.common.exception.BusinessException;
import com.rayflow.common.result.ResultCode;
import com.rayflow.server.mapper.SchedulerExecutionMapper;
import com.rayflow.server.model.entity.SchedulerExecution;
import lombok.RequiredArgsConstructor;
import org.springframework.stereotype.Service;

import java.time.LocalDateTime;
import java.util.Collection;

import static com.rayflow.server.model.enums.SchedulerConstants.EXECUTION_STATUS_CANCELED;
import static com.rayflow.server.model.enums.SchedulerConstants.EXECUTION_STATUS_PENDING;
import static com.rayflow.server.model.enums.SchedulerConstants.EXECUTION_STATUS_RUNNING;

@Service
@RequiredArgsConstructor
class SchedulerExecutionState {

    private final SchedulerExecutionMapper executionMapper;

    void requireRunning(Long executionId) {
        SchedulerExecution execution = executionMapper.selectById(executionId);
        if (execution != null && EXECUTION_STATUS_CANCELED.equals(execution.getStatus())) {
            throw new BusinessException(ResultCode.BAD_REQUEST.getCode(), "工作流运行已取消");
        }
        if (execution == null || !EXECUTION_STATUS_RUNNING.equals(execution.getStatus())) {
            throw new BusinessException(ResultCode.BAD_REQUEST.getCode(), "工作流运行状态已结束");
        }
    }

    String status(Long executionId) {
        SchedulerExecution execution = executionMapper.selectById(executionId);
        return execution == null ? null : execution.getStatus();
    }

    boolean isRunning(Long executionId) {
        return EXECUTION_STATUS_RUNNING.equals(status(executionId));
    }

    boolean claim(SchedulerExecution execution) {
        if (execution == null || execution.getId() == null) {
            return false;
        }
        if (!EXECUTION_STATUS_PENDING.equals(execution.getStatus())) {
            return false;
        }
        LocalDateTime now = LocalDateTime.now();
        SchedulerExecution running = new SchedulerExecution();
        running.setStatus(EXECUTION_STATUS_RUNNING);
        running.setMessage("工作流已获得执行线程，开始运行");
        running.setHeartbeatAt(now);
        running.setUpdatedAt(now);
        int updated = executionMapper.update(running, new LambdaUpdateWrapper<SchedulerExecution>()
                .eq(SchedulerExecution::getId, execution.getId())
                .eq(SchedulerExecution::getStatus, EXECUTION_STATUS_PENDING));
        if (updated == 0) {
            return false;
        }
        execution.setStatus(EXECUTION_STATUS_RUNNING);
        execution.setMessage("工作流已获得执行线程，开始运行");
        execution.setHeartbeatAt(now);
        return true;
    }

    void heartbeat(Collection<Long> executionIds) {
        if (executionIds == null || executionIds.isEmpty()) {
            return;
        }
        LocalDateTime now = LocalDateTime.now();
        SchedulerExecution heartbeat = new SchedulerExecution();
        heartbeat.setHeartbeatAt(now);
        heartbeat.setUpdatedAt(now);
        executionMapper.update(heartbeat, new LambdaUpdateWrapper<SchedulerExecution>()
                .in(SchedulerExecution::getId, executionIds)
                .in(SchedulerExecution::getStatus, EXECUTION_STATUS_PENDING, EXECUTION_STATUS_RUNNING));
    }

    boolean completeIfRunning(SchedulerExecution execution) {
        SchedulerExecution terminal = new SchedulerExecution();
        terminal.setStatus(execution.getStatus());
        terminal.setMessage(execution.getMessage());
        terminal.setFinishedAt(execution.getFinishedAt());
        terminal.setHeartbeatAt(execution.getHeartbeatAt());
        terminal.setUpdatedAt(execution.getFinishedAt());
        return executionMapper.update(terminal, new LambdaUpdateWrapper<SchedulerExecution>()
                .eq(SchedulerExecution::getId, execution.getId())
                .eq(SchedulerExecution::getStatus, EXECUTION_STATUS_RUNNING)) > 0;
    }
}
