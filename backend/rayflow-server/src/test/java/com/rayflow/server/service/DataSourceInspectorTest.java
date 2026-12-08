package com.rayflow.server.service;

import com.rayflow.common.exception.BusinessException;
import org.junit.jupiter.api.Test;

import javax.net.ssl.SSLHandshakeException;
import java.sql.SQLException;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertThrows;

class DataSourceInspectorTest {

    @Test
    void acceptsMongoTopologyOptionsWithoutEmbeddingCredentials() {
        var uri = DataSourceInspector.parseMongoUri("mongodb://primary.example.test,secondary.example.test/app?replicaSet=rs0&authSource=admin");
        assertEquals("app", uri.getDatabase());
        assertEquals(2, uri.getHosts().size());
        assertThrows(BusinessException.class,
                () -> DataSourceInspector.parseMongoUri("mongodb://user:password@cluster.example.test/"));
        assertThrows(BusinessException.class,
                () -> DataSourceInspector.parseMongoUri("mongodb://cluster.example.test/?proxyHost=proxy.example.test"));
    }

    @Test
    void classifiesDriverFailuresWithoutForwardingDriverMessages() {
        var authentication = DataSourceInspector.failed(new SQLException("server echoed a sensitive value", "28P01"));
        assertFalse(authentication.reachable());
        assertEquals("AUTH", authentication.code());
        assertFalse(authentication.message().contains("sensitive value"));
        assertEquals("ACCESS", DataSourceInspector.failed(new SQLException("denied", "42501")).code());
        assertEquals("TLS", DataSourceInspector.failed(new SQLException("wrapped", new SSLHandshakeException("detail"))).code());
    }
}
