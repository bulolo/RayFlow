package com.rayflow.server.service.submit;

import com.rayflow.server.model.entity.Job;
import com.rayflow.server.model.entity.PaimonCatalog;

import java.util.List;

/** Dispatches lineage extraction to formats whose source and sink datasets can be identified safely. */
public final class FlinkJobLineageExtractor {
    private FlinkJobLineageExtractor() { }

    public static boolean supports(Job job) {
        return job != null && ("SQL".equalsIgnoreCase(job.getJobType()) || PaimonActionLineageExtractor.supports(job));
    }

    public static List<FlinkSqlLineageExtractor.Edge> extract(Job job, List<PaimonCatalog> catalogs) {
        if (job == null) return List.of();
        if ("SQL".equalsIgnoreCase(job.getJobType())) {
            return FlinkSqlLineageExtractor.extract(job.getContent());
        }
        return PaimonActionLineageExtractor.extract(job, catalogs);
    }
}
