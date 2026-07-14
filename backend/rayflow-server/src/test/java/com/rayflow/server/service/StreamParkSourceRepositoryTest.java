package com.rayflow.server.service;

import com.rayflow.common.exception.BusinessException;
import org.junit.jupiter.api.Test;

import static org.junit.jupiter.api.Assertions.assertDoesNotThrow;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;

class StreamParkSourceRepositoryTest {

    @Test
    void queryPrefersNewestCandidateAndFallsBackToEffectiveSql() {
        String query = StreamParkSourceRepository.STREAM_PARK_JOB_QUERY;

        assertTrue(query.contains("s2.candidate = 1"));
        assertTrue(query.contains("NULLIF(TRIM(s2.sql), '') IS NOT NULL"));
        assertTrue(query.contains("ORDER BY s2.version DESC, s2.create_time DESC, s2.id DESC"));
        assertTrue(query.indexOf("SELECT s2.id") < query.indexOf("e.target_id"));
        assertTrue(query.contains("LEFT JOIN t_user u ON u.user_id = a.user_id"));
        assertTrue(query.contains("AS source_creator"));
    }

    @Test
    void rejectsFlinkSqlJobWithoutCandidateOrEffectiveSql() {
        assertThrows(BusinessException.class,
                () -> StreamParkSourceRepository.validateSelectedSql(2, "missing-sql", null));
        assertDoesNotThrow(
                () -> StreamParkSourceRepository.validateSelectedSql(1, "jar-job", null));
    }
}
