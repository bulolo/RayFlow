package com.rayflow.server.service.lineage;

import com.baomidou.mybatisplus.core.conditions.query.LambdaQueryWrapper;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.rayflow.server.mapper.DebeziumCdcJobMapper;
import com.rayflow.server.mapper.JobLineageMapper;
import com.rayflow.server.mapper.JobMapper;
import com.rayflow.server.mapper.PaimonCatalogMapper;
import com.rayflow.server.model.entity.DebeziumCdcJob;
import com.rayflow.server.model.entity.Job;
import com.rayflow.server.model.entity.JobLineage;
import com.rayflow.server.model.entity.PaimonCatalog;
import com.rayflow.server.model.response.job.JobLineageRebuildResponse;
import com.rayflow.server.model.response.job.JobLineageResponse;
import com.rayflow.server.service.TenantAccessService;
import com.rayflow.server.service.VariableService;
import lombok.RequiredArgsConstructor;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.util.HashMap;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Objects;
import java.util.Set;
import java.util.stream.Collectors;

@Service
@RequiredArgsConstructor
public class JobLineageService {

    private final JobMapper jobMapper;
    private final JobLineageMapper jobLineageMapper;
    private final DebeziumCdcJobMapper debeziumCdcJobMapper;
    private final PaimonCatalogMapper paimonCatalogMapper;
    private final TenantAccessService tenantAccessService;
    private final VariableService variableService;
    private final ObjectMapper objectMapper;

    /** Called after the job definition has been persisted in the editing transaction. */
    @Transactional
    public void refreshForSavedJob(Job job) {
        Long tenantId = job.getTenantId();
        if (!Boolean.TRUE.equals(job.getGenerateLineage()) || !FlinkJobLineageExtractor.supports(job)) {
            jobLineageMapper.deleteForJob(job.getId(), tenantId);
            return;
        }
        boolean needsPaimonMetadata = PaimonActionLineageExtractor.supports(job);
        replaceStoredLineage(job,
                needsPaimonMetadata ? listPaimonCatalogs(tenantId) : List.of(),
                needsPaimonMetadata ? loadDebeziumSourceTableNames(tenantId) : Map.of());
    }

    public void populateJobSummaryLineage(List<Job> jobs, Long tenantId) {
        List<Long> jobIds = jobs.stream().map(Job::getId).filter(Objects::nonNull).toList();
        if (jobIds.isEmpty()) return;
        Map<Long, List<JobLineage>> lineageByJob = jobLineageMapper.selectList(
                        new LambdaQueryWrapper<JobLineage>().eq(JobLineage::getTenantId, tenantId).in(JobLineage::getJobId, jobIds))
                .stream().collect(Collectors.groupingBy(JobLineage::getJobId));
        jobs.forEach(job -> {
            List<JobLineage> edges = lineageByJob.getOrDefault(job.getId(), List.of());
            job.setLineageSources(edges.stream().map(JobLineage::getSourceTable).distinct().sorted().toList());
            job.setLineageTargets(edges.stream().map(JobLineage::getTargetTable).distinct().sorted().toList());
        });
    }

    public List<JobLineageResponse> listCurrentTenantGraph() {
        Long tenantId = tenantAccessService.requireCurrentTenantId();
        List<JobLineage> storedEdges = jobLineageMapper.listForTenant(tenantId);
        Set<Long> jobIds = storedEdges.stream().map(JobLineage::getJobId).collect(Collectors.toSet());
        Map<Long, Job> lineageJobs = jobIds.isEmpty() ? Map.of() : jobMapper.selectList(new LambdaQueryWrapper<Job>()
                        .select(Job::getId, Job::getJobName, Job::getStatus, Job::getJobType,
                                Job::getMainClass, Job::getArgs, Job::getGenerateLineage)
                        .eq(Job::getTenantId, tenantId).in(Job::getId, jobIds).eq(Job::getGenerateLineage, true))
                .stream().filter(FlinkJobLineageExtractor::supports)
                .collect(Collectors.toMap(Job::getId, job -> job));
        List<JobLineage> edges = storedEdges.stream().filter(edge -> lineageJobs.containsKey(edge.getJobId())).toList();
        List<JobLineageResponse> response = edges.stream().map(edge -> JobLineageResponse.builder()
                .jobId(edge.getJobId()).jobName(lineageJobs.get(edge.getJobId()).getJobName())
                .jobType(lineageJobs.get(edge.getJobId()).getJobType())
                .runtimeModeSnapshot(edge.getRuntimeModeSnapshot())
                .status(lineageJobs.get(edge.getJobId()).getStatus())
                .sourceTable(lineageSourceLabel(edge))
                .sourceType(edge.getSourceType()).targetTable(edge.getTargetTable())
                .statementIndex(edge.getStatementIndex()).build()).collect(Collectors.toList());
        List<DebeziumCdcJob> debeziumJobs = listActiveDebeziumJobs(tenantId);
        for (DebeziumCdcJob job : debeziumJobs) {
            for (FlinkSqlLineageExtractor.Edge edge : DebeziumLineageExtractor.extract(job, objectMapper)) {
                response.add(JobLineageResponse.builder()
                        // Debezium and Flink jobs use separate ID sequences. Negative IDs keep graph node IDs distinct.
                        .jobId(-job.getId())
                        .jobDisplayId(job.getId())
                        .jobName(job.getJobName())
                        .jobType("DEBEZIUM")
                        .runtimeModeSnapshot("STREAMING")
                        .status(job.getStatus())
                        .sourceTable(edge.sourceTable())
                        .sourceType(edge.sourceType())
                        .targetTable(edge.targetTable())
                        .statementIndex(edge.statementIndex())
                        .build());
            }
        }
        return response;
    }

    private static String lineageSourceLabel(JobLineage edge) {
        if ("VALUES".equalsIgnoreCase(edge.getSourceType())) return "常量值";
        if ("LITERAL".equalsIgnoreCase(edge.getSourceType())) return "常量表达式";
        if ("UNKNOWN".equalsIgnoreCase(edge.getSourceType())) return "未识别来源";
        return edge.getSourceTable();
    }

    private int replaceStoredLineage(Job job, List<PaimonCatalog> catalogs, Map<String, String> sourceTableNamesByKafkaTopic) {
        jobLineageMapper.deleteForJob(job.getId(), job.getTenantId());
        Job resolvedJob = new Job();
        resolvedJob.setJobType(job.getJobType());
        resolvedJob.setMainClass(job.getMainClass());
        resolvedJob.setTenantId(job.getTenantId());
        resolvedJob.setContent(variableService.renderText(job.getContent(), job.getTenantId(), Map.of(), false));
        resolvedJob.setArgs(variableService.renderText(job.getArgs(), job.getTenantId(), Map.of(), false));
        List<FlinkSqlLineageExtractor.Edge> edges = FlinkJobLineageExtractor.extract(
                resolvedJob, catalogs, sourceTableNamesByKafkaTopic);
        for (FlinkSqlLineageExtractor.Edge edge : edges) {
            JobLineage lineage = new JobLineage();
            lineage.setTenantId(job.getTenantId());
            lineage.setJobId(job.getId());
            lineage.setRuntimeModeSnapshot(job.getRuntimeMode());
            lineage.setSourceTable(edge.sourceTable());
            lineage.setSourceType(edge.sourceType());
            lineage.setTargetTable(edge.targetTable());
            lineage.setStatementIndex(edge.statementIndex());
            jobLineageMapper.insert(lineage);
        }
        return edges.size();
    }

    @Transactional
    public JobLineageRebuildResponse rebuildCurrentTenantGraph() {
        Long tenantId = tenantAccessService.requireCurrentTenantId();
        List<Job> candidateJobs = jobMapper.selectList(new LambdaQueryWrapper<Job>()
                .select(Job::getId, Job::getTenantId, Job::getJobType, Job::getContent,
                        Job::getMainClass, Job::getArgs, Job::getRuntimeMode)
                .eq(Job::getTenantId, tenantId)
                .in(Job::getJobType, "SQL", "JAR")
                .eq(Job::getGenerateLineage, true)
                .eq(Job::getDeleted, 0));
        boolean needsPaimonMetadata = candidateJobs.stream().anyMatch(PaimonActionLineageExtractor::supports);
        List<PaimonCatalog> catalogs = needsPaimonMetadata ? listPaimonCatalogs(tenantId) : List.of();
        Map<String, String> sourceTableNamesByKafkaTopic = needsPaimonMetadata
                ? loadDebeziumSourceTableNames(tenantId) : Map.of();
        int processedJobCount = 0;
        int relationCount = 0;
        for (Job job : candidateJobs) {
            if (!FlinkJobLineageExtractor.supports(job)) {
                jobLineageMapper.deleteForJob(job.getId(), tenantId);
                continue;
            }
            processedJobCount++;
            relationCount += replaceStoredLineage(job, catalogs, sourceTableNamesByKafkaTopic);
        }
        return JobLineageRebuildResponse.builder()
                .processedJobCount(processedJobCount)
                .relationCount(relationCount)
                .build();
    }

    private Map<String, String> loadDebeziumSourceTableNames(Long tenantId) {
        Map<String, Set<String>> sourceNamesByTopic = new HashMap<>();
        List<DebeziumCdcJob> debeziumJobs = listActiveDebeziumJobs(tenantId);
        for (DebeziumCdcJob job : debeziumJobs) {
            for (FlinkSqlLineageExtractor.Edge edge : DebeziumLineageExtractor.extract(job, objectMapper)) {
                String target = edge.targetTable();
                if (!target.startsWith("kafka://")) continue;
                String source = edge.sourceTable();
                int lastSeparator = Math.max(source.lastIndexOf('.'), source.lastIndexOf('/'));
                if (lastSeparator < 0 || lastSeparator == source.length() - 1) continue;
                String topic = target.substring("kafka://".length()).toLowerCase(Locale.ROOT);
                sourceNamesByTopic.computeIfAbsent(topic, ignored -> new LinkedHashSet<>())
                        .add(source.substring(lastSeparator + 1));
            }
        }
        Map<String, String> uniqueNamesByTopic = new HashMap<>();
        sourceNamesByTopic.forEach((topic, names) -> {
            if (names.size() == 1) uniqueNamesByTopic.put(topic, names.iterator().next());
        });
        return uniqueNamesByTopic;
    }

    private List<PaimonCatalog> listPaimonCatalogs(Long tenantId) {
        return paimonCatalogMapper.selectList(
                new LambdaQueryWrapper<PaimonCatalog>().eq(PaimonCatalog::getTenantId, tenantId));
    }

    private List<DebeziumCdcJob> listActiveDebeziumJobs(Long tenantId) {
        return debeziumCdcJobMapper.selectList(new LambdaQueryWrapper<DebeziumCdcJob>()
                .eq(DebeziumCdcJob::getTenantId, tenantId)
                .eq(DebeziumCdcJob::getStatus, "ACTIVE")
                .eq(DebeziumCdcJob::getDeleted, 0));
    }
}
