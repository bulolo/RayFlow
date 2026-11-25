package com.rayflow.server.service.submit;

import com.rayflow.common.exception.BusinessException;
import org.junit.jupiter.api.Test;

import static org.junit.jupiter.api.Assertions.assertArrayEquals;
import static org.junit.jupiter.api.Assertions.assertThrows;

class FlinkApplicationArgumentsTest {

    @Test
    void tokenizeRespectsQuotedValues() {
        assertArrayEquals(
                new String[] {
                        "mysql_sync_database",
                        "--including_tables",
                        "sap_outstock_receipt",
                        "--table_conf",
                        "snapshot.time-retained=6h"
                },
                FlinkApplicationArguments.tokenize("""
                        mysql_sync_database
                        --including_tables "sap_outstock_receipt"
                        --table_conf snapshot.time-retained=6h
                        """)
        );
    }

    @Test
    void tokenizeKeepsWhitespaceInsideQuotes() {
        assertArrayEquals(
                new String[] {"--name", "hello world", "--literal", "a b"},
                FlinkApplicationArguments.tokenize("--name 'hello world' --literal a\\ b")
        );
    }

    @Test
    void tokenizeRejectsUnclosedQuote() {
        assertThrows(BusinessException.class,
                () -> FlinkApplicationArguments.tokenize("--including_tables \"sap_outstock_receipt"));
    }
}
