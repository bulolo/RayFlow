package com.rayflow.server.service.submit;

import org.junit.jupiter.api.Test;

import static org.junit.jupiter.api.Assertions.assertArrayEquals;
import static org.junit.jupiter.api.Assertions.assertThrows;

class K8sFlinkDeploymentManifestBuilderTest {

    @Test
    void splitArgsRespectsQuotedValues() {
        assertArrayEquals(
                new String[] {
                        "mysql_sync_database",
                        "--including_tables",
                        "sap_outstock_receipt",
                        "--table_conf",
                        "snapshot.time-retained=6h"
                },
                K8sFlinkDeploymentManifestBuilder.splitArgs("""
                        mysql_sync_database
                        --including_tables "sap_outstock_receipt"
                        --table_conf snapshot.time-retained=6h
                        """)
        );
    }

    @Test
    void splitArgsKeepsWhitespaceInsideQuotes() {
        assertArrayEquals(
                new String[] {"--name", "hello world", "--literal", "a b"},
                K8sFlinkDeploymentManifestBuilder.splitArgs("--name 'hello world' --literal a\\ b")
        );
    }

    @Test
    void splitArgsRejectsUnclosedQuote() {
        assertThrows(RuntimeException.class,
                () -> K8sFlinkDeploymentManifestBuilder.splitArgs("--including_tables \"sap_outstock_receipt"));
    }
}
