package com.rayflow.server.service;

import com.baomidou.mybatisplus.core.conditions.Wrapper;
import com.rayflow.common.exception.BusinessException;
import com.rayflow.server.mapper.JobMapper;
import com.rayflow.server.mapper.JobVersionMapper;
import com.rayflow.server.mapper.StarRocksConnectionMapper;
import com.rayflow.server.mapper.StarRocksDeploymentRecordMapper;
import com.rayflow.server.model.entity.StarRocksConnection;
import com.rayflow.server.security.SecretCipher;
import org.junit.jupiter.api.Test;

import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.doReturn;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.spy;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

class StarRocksConnectionServiceTest {

    @Test
    void refusesToDeleteConnectionReferencedByRetainedJobVersionSnapshot() {
        JobMapper jobMapper = mock(JobMapper.class);
        JobVersionMapper jobVersionMapper = mock(JobVersionMapper.class);
        StarRocksConnectionService service = spy(new StarRocksConnectionService(
                mock(TenantAccessService.class),
                mock(SecretCipher.class),
                jobMapper,
                jobVersionMapper,
                mock(StarRocksDeploymentRecordMapper.class)));
        StarRocksConnection connection = new StarRocksConnection();
        connection.setId(42L);
        connection.setTenantId(7L);
        doReturn(connection).when(service).getRequired(42L);
        when(jobMapper.selectCount(any(Wrapper.class))).thenReturn(0L);
        when(jobVersionMapper.countActiveStarRocksConnectionReferences(7L, 42L)).thenReturn(2L);

        assertThatThrownBy(() -> service.deleteConnection(42L))
                .isInstanceOf(BusinessException.class)
                .hasMessageContaining("2 个已保留版本引用");

        verify(jobVersionMapper).countActiveStarRocksConnectionReferences(7L, 42L);
    }
}
