package com.rayflow.server.service;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.rayflow.server.config.properties.RayflowArtifactProperties;
import com.rayflow.server.mapper.PaimonCatalogMapper;
import com.rayflow.server.mapper.VariableMapper;
import com.rayflow.server.model.entity.PaimonCatalog;
import com.rayflow.server.model.entity.Tenant;
import com.rayflow.server.model.entity.Variable;
import com.rayflow.server.security.SecretCipher;
import org.junit.jupiter.api.Test;
import org.mockito.ArgumentCaptor;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

class BuiltinPaimonCatalogProvisionerTest {

    @Test
    void provisionsDistinctQuotedBuiltinCatalog() {
        PaimonCatalogMapper catalogMapper = mock(PaimonCatalogMapper.class);
        VariableMapper variableMapper = mock(VariableMapper.class);
        SecretCipher secretCipher = mock(SecretCipher.class);
        when(catalogMapper.selectOne(any())).thenReturn(null);
        when(variableMapper.selectOne(any())).thenReturn(null);
        when(secretCipher.encrypt("secret-key")).thenReturn("encrypted-secret-key");

        RayflowArtifactProperties properties = new RayflowArtifactProperties(
                new RayflowArtifactProperties.S3(
                        "http://rustfs:9000",
                        "http://rustfs:9000",
                        "access-key",
                        "secret-key",
                        "rayflow-artifacts",
                        "rayflow-lake",
                        "us-east-1",
                        true));
        BuiltinPaimonCatalogProvisioner provisioner = new BuiltinPaimonCatalogProvisioner(
                catalogMapper,
                variableMapper,
                properties,
                secretCipher,
                new ObjectMapper());
        Tenant tenant = new Tenant();
        tenant.setId(7L);
        tenant.setTenantSlug("dev");

        provisioner.provision(tenant);

        ArgumentCaptor<PaimonCatalog> catalogCaptor = ArgumentCaptor.forClass(PaimonCatalog.class);
        verify(catalogMapper).insert(catalogCaptor.capture());
        PaimonCatalog catalog = catalogCaptor.getValue();
        assertEquals("rayflow-paimon", catalog.getCatalogName());
        assertEquals("s3://rayflow-artifacts/lakehouse/dev", catalog.getWarehouse());
        assertTrue(catalog.getOptions().contains("encrypted-secret-key"));

        ArgumentCaptor<Variable> variableCaptor = ArgumentCaptor.forClass(Variable.class);
        verify(variableMapper).insert(variableCaptor.capture());
        Variable variable = variableCaptor.getValue();
        assertEquals("rayflow-paimon-catalog", variable.getVariableName());
        assertTrue(variable.getVariableValue().contains("CREATE CATALOG `rayflow-paimon` WITH"));
        assertTrue(variable.getVariableValue().contains("USE CATALOG `rayflow-paimon`;"));
        assertFalse(variable.getVariableValue().contains("CREATE CATALOG paimon WITH"));
    }
}
