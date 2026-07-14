package com.rayflow.server.model.constants;

import org.junit.jupiter.api.Test;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertNull;
import static org.junit.jupiter.api.Assertions.assertTrue;

class PaimonCdcActionsTest {

    @Test
    void resolvesOnlySupportedActions() {
        assertEquals(
                BuiltinResourceNames.POSTGRES_CDC_JAR_RESOURCE,
                PaimonCdcActions.resolve("postgres_sync_table --warehouse s3://bucket/path").resourceName());
        assertNull(PaimonCdcActions.resolve("postgres_sync_database --warehouse s3://bucket/path"));
        assertTrue(PaimonCdcActions.looksLikeCdcAction("postgres_sync_database"));
        assertFalse(PaimonCdcActions.looksLikeCdcAction("compact --warehouse s3://bucket/path"));
    }
}
