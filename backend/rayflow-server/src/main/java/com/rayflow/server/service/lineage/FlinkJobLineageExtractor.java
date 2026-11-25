package com.rayflow.server.service.lineage;

import com.rayflow.server.model.entity.Job;
import com.rayflow.server.model.entity.PaimonCatalog;

import java.util.List;
import java.util.Map;

/** Dispatches lineage extraction to formats whose source and sink datasets can be identified safely. */
final class FlinkJobLineageExtractor {
    private FlinkJobLineageExtractor() { }

    static boolean supports(Job job) {
        return job != null && ("SQL".equalsIgnoreCase(job.getJobType()) || PaimonActionLineageExtractor.supports(job));
    }

    static List<FlinkSqlLineageExtractor.Edge> extract(
            Job job, List<PaimonCatalog> catalogs, Map<String, String> sourceTableNamesByKafkaTopic) {
        if (job == null) return List.of();
        if ("SQL".equalsIgnoreCase(job.getJobType())) {
            return FlinkSqlLineageExtractor.extract(job.getContent());
        }
        return PaimonActionLineageExtractor.extract(job, catalogs, sourceTableNamesByKafkaTopic);
    }
}
