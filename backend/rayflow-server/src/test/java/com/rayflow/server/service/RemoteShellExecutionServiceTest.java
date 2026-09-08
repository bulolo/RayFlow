package com.rayflow.server.service;

import com.rayflow.common.exception.BusinessException;
import org.junit.jupiter.api.Test;

import java.util.Map;

import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.verifyNoInteractions;

class RemoteShellExecutionServiceTest {

    @Test
    void honorsCancellationRequestedBeforeWorkerStarts() {
        ServerConnectionService connectionService = mock(ServerConnectionService.class);
        RemoteShellExecutionService service = new RemoteShellExecutionService(connectionService);
        String executionKey = RemoteShellExecutionService.jobExecutionKey(41L);

        service.cancelExecution(executionKey);

        assertThrows(BusinessException.class, () -> service.executeScript(
                executionKey, 9L, 2L, "hostname", null, Map.of(), 0));
        verifyNoInteractions(connectionService);
    }
}
