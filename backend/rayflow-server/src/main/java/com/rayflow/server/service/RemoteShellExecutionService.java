package com.rayflow.server.service;

import com.jcraft.jsch.ChannelExec;
import com.rayflow.common.exception.BusinessException;
import com.rayflow.common.result.ResultCode;
import com.rayflow.server.model.entity.ServerConnection;
import lombok.RequiredArgsConstructor;
import org.springframework.stereotype.Service;

import java.io.ByteArrayInputStream;
import java.io.ByteArrayOutputStream;
import java.nio.charset.StandardCharsets;
import java.time.Duration;
import java.util.Map;
import java.util.Set;
import java.util.concurrent.ConcurrentHashMap;

@Service
@RequiredArgsConstructor
public class RemoteShellExecutionService {
    private static final int MAX_CAPTURE_BYTES = 1024 * 1024;
    private final ServerConnectionService serverConnectionService;
    private final Map<String, ChannelExec> activeChannels = new ConcurrentHashMap<>();
    private final Set<String> canceledExecutions = ConcurrentHashMap.newKeySet();

    public ShellResult executeScript(
            String executionKey,
            Long connectionId,
            Long tenantId,
            String script,
            String shellWorkingDirectory,
            Map<String, String> variables,
            int timeoutMinutes) {
        throwIfCanceled(executionKey);
        ServerConnection connection = serverConnectionService.getRequiredForTenant(connectionId, tenantId);
        String payload = buildScript(script, variables);
        LimitedOutputStream stdout = new LimitedOutputStream(MAX_CAPTURE_BYTES);
        LimitedOutputStream stderr = new LimitedOutputStream(MAX_CAPTURE_BYTES);
        ChannelExec channel = null;
        try (ServerConnectionService.SshSessionHandle handle = serverConnectionService.openSshSession(connection)) {
            channel = (ChannelExec) handle.session().openChannel("exec");
            channel.setCommand(shellCommand(shellWorkingDirectory));
            channel.setInputStream(new ByteArrayInputStream(payload.getBytes(StandardCharsets.UTF_8)));
            channel.setOutputStream(stdout);
            channel.setErrStream(stderr);
            activeChannels.put(executionKey, channel);
            throwIfCanceled(executionKey);
            channel.connect(10_000);
            long deadlineNanos = timeoutMinutes > 0
                    ? System.nanoTime() + Duration.ofMinutes(timeoutMinutes).toNanos()
                    : Long.MAX_VALUE;
            while (!channel.isClosed()) {
                throwIfCanceled(executionKey);
                if (Thread.currentThread().isInterrupted()) {
                    throw new BusinessException(ResultCode.BAD_REQUEST.getCode(), "Shell 执行被中断");
                }
                if (System.nanoTime() >= deadlineNanos) {
                    throw new BusinessException(ResultCode.BAD_REQUEST.getCode(),
                            "Shell 运行超时，超过 " + timeoutMinutes + " 分钟未完成");
                }
                Thread.sleep(200L);
            }
            return new ShellResult(channel.getExitStatus(), stdout.content(), stderr.content(), stdout.truncated(), stderr.truncated());
        } catch (BusinessException e) {
            throw e;
        } catch (InterruptedException e) {
            Thread.currentThread().interrupt();
            throw new BusinessException(ResultCode.BAD_REQUEST.getCode(), "Shell 执行被中断");
        } catch (Exception e) {
            throw new BusinessException(ResultCode.BAD_REQUEST.getCode(), "远程 Shell 执行失败: " + safeMessage(e));
        } finally {
            activeChannels.remove(executionKey);
            canceledExecutions.remove(executionKey);
            if (channel != null && channel.isConnected()) {
                channel.disconnect();
            }
        }
    }

    public void cancelExecution(String executionKey) {
        canceledExecutions.add(executionKey);
        ChannelExec channel = activeChannels.remove(executionKey);
        if (channel != null) {
            channel.disconnect();
        }
    }

    private void throwIfCanceled(String executionKey) {
        if (canceledExecutions.remove(executionKey)) {
            throw new BusinessException(ResultCode.BAD_REQUEST.getCode(), "Shell 执行已取消");
        }
    }

    public static String jobExecutionKey(Long executionId) {
        return "job:" + executionId;
    }

    public static String schedulerNodeExecutionKey(Long executionId) {
        return "scheduler-node:" + executionId;
    }

    private static String buildScript(String script, Map<String, String> variables) {
        StringBuilder value = new StringBuilder("set -o pipefail\n");
        if (variables != null) {
            variables.forEach((key, variableValue) -> {
                if (key != null && key.matches("[A-Za-z_][A-Za-z0-9_]*")) {
                    value.append("export ").append(key).append('=').append(shellQuote(variableValue)).append('\n');
                }
            });
        }
        value.append(script == null ? "" : script);
        if (value.length() == 0 || value.charAt(value.length() - 1) != '\n') {
            value.append('\n');
        }
        return value.toString();
    }

    private static String shellCommand(String shellWorkingDirectory) {
        if (shellWorkingDirectory == null || shellWorkingDirectory.isBlank()) {
            return "exec /bin/bash -se";
        }
        return "cd -- " + shellQuote(shellWorkingDirectory.trim()) + " && exec /bin/bash -se";
    }

    private static String shellQuote(String value) {
        String safe = value == null ? "" : value;
        return "'" + safe.replace("'", "'\"'\"'") + "'";
    }

    private static String safeMessage(Exception error) {
        return error.getMessage() == null || error.getMessage().isBlank()
                ? error.getClass().getSimpleName() : error.getMessage();
    }

    public record ShellResult(int exitCode, String stdout, String stderr, boolean stdoutTruncated, boolean stderrTruncated) {
    }

    private static final class LimitedOutputStream extends ByteArrayOutputStream {
        private final int limit;
        private boolean truncated;

        private LimitedOutputStream(int limit) {
            this.limit = limit;
        }

        @Override
        public synchronized void write(byte[] bytes, int offset, int length) {
            int writable = Math.min(length, Math.max(0, limit - count));
            if (writable > 0) {
                super.write(bytes, offset, writable);
            }
            truncated |= writable < length;
        }

        @Override
        public synchronized void write(int value) {
            if (count < limit) {
                super.write(value);
            } else {
                truncated = true;
            }
        }

        private String content() {
            return toString(StandardCharsets.UTF_8);
        }

        private boolean truncated() {
            return truncated;
        }
    }
}
