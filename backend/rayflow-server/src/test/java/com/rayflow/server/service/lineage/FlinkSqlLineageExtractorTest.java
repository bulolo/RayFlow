package com.rayflow.server.service.lineage;

import org.junit.jupiter.api.Test;

import java.util.List;

import static org.junit.jupiter.api.Assertions.assertEquals;

class FlinkSqlLineageExtractorTest {

    @Test
    void resolvesPaimonCatalogVariableForLineageSources() {
        String sql = """
                ${paimon-catalog}
                CREATE TABLE IF NOT EXISTS dim_bpm_organization (id INT)
                WITH ('connector' = 'paimon');
                INSERT INTO dim_bpm_organization
                SELECT o.id
                FROM `user`.ods_organization o
                LEFT JOIN `default`.dwd_bpm_dict_data AS ct ON ct.dict_type = 'currency_type';
                """;

        List<FlinkSqlLineageExtractor.Edge> edges = FlinkSqlLineageExtractor.extract(sql);

        assertEquals(List.of(
                new FlinkSqlLineageExtractor.Edge(
                        "paimon.user.ods_organization", "paimon.default.dim_bpm_organization", 4, "Paimon"),
                new FlinkSqlLineageExtractor.Edge(
                        "paimon.default.dwd_bpm_dict_data", "paimon.default.dim_bpm_organization", 4, "Paimon")
        ), edges);
    }
}
