package com.rayflow.server.service;

import com.rayflow.common.exception.BusinessException;
import com.rayflow.server.mapper.StarRocksDeploymentRecordMapper;
import org.junit.jupiter.api.Test;

import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.when;

class StarRocksDeploymentJobServiceTest {

    private final StarRocksDeploymentRecordMapper recordMapper = mock(StarRocksDeploymentRecordMapper.class);
    private final StarRocksDeploymentJobService service = new StarRocksDeploymentJobService(
            mock(TenantAccessService.class),
            mock(StarRocksConnectionService.class),
            recordMapper,
            mock(UserService.class));

    @Test
    void deleteIsBlockedWhileDeploymentIsNotConfirmedUninstalled() {
        when(recordMapper.selectCount(any())).thenReturn(1L);

        assertThatThrownBy(() -> service.assertNoManagedDeployments(17L, 4L))
                .isInstanceOf(BusinessException.class)
                .hasMessageContaining("请先执行卸载");
    }
}
