package com.rayflow.server.service;

import com.rayflow.common.exception.BusinessException;
import com.rayflow.server.mapper.JobMapper;
import com.rayflow.server.mapper.StarRocksDeploymentRecordMapper;
import com.rayflow.server.model.entity.StarRocksConnection;
import com.rayflow.server.security.SecretCipher;
import org.junit.jupiter.api.Test;

import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.doReturn;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.spy;
import static org.mockito.Mockito.when;

class StarRocksConnectionServiceTest {

    @Test
    void requiresPasswordWhenMovingAnExistingConnection() {
        SecretCipher cipher = mock(SecretCipher.class);
        StarRocksConnectionService service = spy(new StarRocksConnectionService(mock(TenantAccessService.class),
                cipher, mock(JobMapper.class), mock(StarRocksDeploymentRecordMapper.class)));
        StarRocksConnection existing = new StarRocksConnection();
        existing.setFeAddress("existing.example.com");
        existing.setPassword("encrypted-password");
        doReturn(existing).when(service).getRequired(42L);
        StarRocksConnection changes = new StarRocksConnection();
        changes.setFeAddress("updated.example.com");

        assertThatThrownBy(() -> service.updateConnection(42L, changes))
                .isInstanceOf(BusinessException.class)
                .hasMessageContaining("请重新填写密码");
        service.validatePasswordReuse(existing, "EXISTING.example.com", 9030, null);
        service.validatePasswordReuse(existing, "updated.example.com", 9030, "updated-password");
    }

    @Test
    void refusesToDeleteConnectionWithUnconfirmedManagedDeployment() {
        JobMapper jobMapper = mock(JobMapper.class);
        StarRocksDeploymentRecordMapper deploymentRecordMapper = mock(StarRocksDeploymentRecordMapper.class);
        StarRocksConnectionService service = spy(new StarRocksConnectionService(
                mock(TenantAccessService.class),
                mock(SecretCipher.class),
                jobMapper,
                deploymentRecordMapper));
        StarRocksConnection connection = new StarRocksConnection();
        connection.setId(42L);
        connection.setTenantId(7L);
        doReturn(connection).when(service).getRequired(42L);
        when(deploymentRecordMapper.selectCount(any())).thenReturn(1L);

        assertThatThrownBy(() -> service.deleteConnection(42L))
                .isInstanceOf(BusinessException.class)
                .hasMessageContaining("已部署或状态未知");
    }
}
