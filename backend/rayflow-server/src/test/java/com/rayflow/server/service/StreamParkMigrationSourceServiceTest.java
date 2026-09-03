package com.rayflow.server.service;

import com.rayflow.common.exception.BusinessException;
import com.rayflow.server.mapper.StreamParkMigrationSourceMapper;
import com.rayflow.server.model.entity.StreamParkMigrationSource;
import com.rayflow.server.model.entity.User;
import com.rayflow.server.model.request.flink.StreamParkMigrationSourceRequest;
import com.rayflow.server.security.SecretCipher;
import org.junit.jupiter.api.Test;
import org.mockito.ArgumentCaptor;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

class StreamParkMigrationSourceServiceTest {

    @Test
    void savesEncryptedWorkspaceSource() {
        StreamParkMigrationSourceMapper mapper = mock(StreamParkMigrationSourceMapper.class);
        TenantAccessService access = mock(TenantAccessService.class);
        SecretCipher cipher = mock(SecretCipher.class);
        when(access.requireCurrentTenantId()).thenReturn(8L);
        User user = new User();
        user.setId(3L);
        when(access.requireCurrentUser()).thenReturn(user);
        when(cipher.encrypt("secret")).thenReturn("encrypted");

        StreamParkMigrationSourceService service = service(mapper, access, cipher);
        service.save(request("mysql.internal", "secret"));

        ArgumentCaptor<StreamParkMigrationSource> captor = ArgumentCaptor.forClass(StreamParkMigrationSource.class);
        verify(mapper).insert(captor.capture());
        assertEquals(8L, captor.getValue().getTenantId());
        assertEquals("encrypted", captor.getValue().getEncryptedPassword());
    }

    @Test
    void preservesExistingPasswordWhenUpdateLeavesItBlank() {
        StreamParkMigrationSourceMapper mapper = mock(StreamParkMigrationSourceMapper.class);
        StreamParkMigrationSource existing = new StreamParkMigrationSource();
        existing.setId(4L);
        existing.setTenantId(8L);
        existing.setEncryptedPassword("encrypted-old");
        when(mapper.selectOne(any())).thenReturn(existing);
        TenantAccessService access = mock(TenantAccessService.class);
        when(access.requireCurrentTenantId()).thenReturn(8L);

        service(mapper, access, mock(SecretCipher.class)).save(request("mysql.internal", ""));

        ArgumentCaptor<StreamParkMigrationSource> captor = ArgumentCaptor.forClass(StreamParkMigrationSource.class);
        verify(mapper).updateById(captor.capture());
        assertEquals("encrypted-old", captor.getValue().getEncryptedPassword());
    }

    @Test
    void rejectsJdbcUrlInsteadOfHost() {
        StreamParkMigrationSourceMapper mapper = mock(StreamParkMigrationSourceMapper.class);
        TenantAccessService access = mock(TenantAccessService.class);
        when(access.requireCurrentTenantId()).thenReturn(8L);

        assertThrows(BusinessException.class,
                () -> service(mapper, access, mock(SecretCipher.class))
                        .save(request("jdbc:mysql://mysql:3306/streampark", "secret")));
    }

    private static StreamParkMigrationSourceService service(
            StreamParkMigrationSourceMapper mapper,
            TenantAccessService access,
            SecretCipher cipher) {
        return new StreamParkMigrationSourceService(
                mapper,
                mock(StreamParkSourceRepository.class),
                access,
                mock(BuiltinPluginService.class),
                cipher);
    }

    private static StreamParkMigrationSourceRequest request(String host, String password) {
        StreamParkMigrationSourceRequest request = new StreamParkMigrationSourceRequest();
        request.setHost(host);
        request.setPort(3306);
        request.setDatabaseName("streampark");
        request.setUsername("streampark");
        request.setPassword(password);
        return request;
    }
}
