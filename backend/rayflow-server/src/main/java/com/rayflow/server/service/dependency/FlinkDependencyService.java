package com.rayflow.server.service.dependency;

import com.fasterxml.jackson.core.type.TypeReference;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.rayflow.common.exception.BusinessException;
import com.rayflow.server.service.TenantAccessService;
import jakarta.annotation.PreDestroy;
import org.springframework.dao.DuplicateKeyException;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Service;

import java.io.InputStream;
import java.time.LocalDateTime;
import java.util.*;
import java.util.concurrent.*;
import java.util.function.LongConsumer;

@Service
public class FlinkDependencyService {
    public record Request(String profileId, String action, List<String> componentIds, List<Long> artifactIds) { }
    public record Progress(String id, String name, String status, long bytes, String message) { }
    public record Task(String id, String profileId, String action, String status, List<Progress> items) { }
    public record Stored(long id, String profileId, String componentId, String version, String storageUri,
                         String checksum, long byteSize, String status, LocalDateTime createdAt) { }
    public record ExistingResource(long id, String scope, String storageUri, String checksum, String status, long byteSize) { }
    public record ComponentState(FlinkDependencyCatalog.Artifact component, Stored stored, ExistingResource existing) { }
    public record Overview(List<FlinkDependencyCatalog.Profile> profiles, List<ComponentState> components,
                           Task latestTask, List<Stored> cleanupCandidates, boolean canManage, boolean canPublishRuntime, String runtimeStatus) { }
    private static final Set<String> ACTIONS = Set.of("PREPARE", "CHECK", "REDOWNLOAD", "CLEANUP", "PUBLISH_RUNTIME", "RESTART_RUNTIME");
    private final JdbcTemplate db;
    private final ObjectMapper json;
    private final TenantAccessService access;
    private final FlinkDependencyCatalog catalog;
    private final FlinkDependencyDownloader downloader;
    private final FlinkDependencyStorage storage;
    private final BuiltinFlinkRuntimeControl runtimeControl;
    private final ThreadPoolExecutor workers = new ThreadPoolExecutor(2, 2, 0, TimeUnit.SECONDS,
            new SynchronousQueue<>(), r -> { Thread t = new Thread(r, "flink-dependencies"); t.setDaemon(true); return t; });

    public FlinkDependencyService(JdbcTemplate db, ObjectMapper json, TenantAccessService access,
                                  FlinkDependencyCatalog catalog, FlinkDependencyDownloader downloader,
                                  FlinkDependencyStorage storage, BuiltinFlinkRuntimeControl runtimeControl) {
        this.db = db; this.json = json; this.access = access; this.catalog = catalog;
        this.downloader = downloader; this.storage = storage; this.runtimeControl = runtimeControl;
    }

    public Overview overview(String profileId) {
        access.requirePlatformAdmin();
        var profile = catalog.require(profileId);
        List<ComponentState> components = profile.components().stream().map(a -> {
            Stored row = latest(profile.id(), a);
            ExistingResource existing = existingResource(profile, a);
            return new ComponentState(a, row, existing);
        }).toList();
        List<Task> tasks = db.query("SELECT * FROM rf_flink_dependency_task WHERE tenant_id IS NULL AND profile_id=? ORDER BY created_at DESC LIMIT 1",
                (rs, n) -> new Task(rs.getString("id"), rs.getString("profile_id"), rs.getString("action"),
                        rs.getString("status"), readProgress(rs.getString("progress_json"))), profile.id());
        return new Overview(catalog.profiles(), components, tasks.isEmpty() ? null : tasks.get(0), cleanup(), true, true, storage.runtimeStatus(profile.id()));
    }

    public Task start(Request request) {
        access.requirePlatformAdmin();
        if (request == null || request.action() == null || !ACTIONS.contains(request.action())) throw bad("不支持的操作");
        var profile = catalog.require(request.profileId());
        if (!profile.available()) throw bad(profile.reason());
        List<Progress> progress;
        Request normalized;
        if (request.action().equals("CLEANUP")) {
            List<Long> ids = request.artifactIds();
            if (ids == null || ids.isEmpty() || ids.size() > 100 || new HashSet<>(ids).size() != ids.size()) throw bad("请选择待清理的旧包");
            Map<Long, Stored> allowed = new HashMap<>();
            cleanup().forEach(a -> allowed.put(a.id(), a));
            if (!allowed.keySet().containsAll(ids)) throw bad("清理清单已变化，请刷新后重新确认");
            progress = ids.stream().map(id -> new Progress(id.toString(), allowed.get(id).componentId(), "QUEUED", 0, "")).toList();
            normalized = new Request(profile.id(), request.action(), List.of(), List.copyOf(ids));
        } else if (request.action().equals("RESTART_RUNTIME")) {
            if (!"PUBLISHED".equals(storage.runtimeStatus(profile.id()))) throw bad("请先准备并发布内置运行时依赖");
            progress = List.of(new Progress("runtime", "内置 Flink", "QUEUED", 0, ""));
            normalized = new Request(profile.id(), request.action(), List.of(), List.of());
        } else {
            List<String> ids = request.action().equals("PUBLISH_RUNTIME") ? null : request.componentIds();
            if (ids == null || ids.isEmpty()) ids = profile.components().stream().map(FlinkDependencyCatalog.Artifact::id).toList();
            if (ids.size() > profile.components().size() || new HashSet<>(ids).size() != ids.size()) throw bad("组件选择不合法");
            progress = ids.stream().map(id -> new Progress(id, catalog.requireArtifact(profile, id).name(), "QUEUED", 0, "")).toList();
            normalized = new Request(profile.id(), request.action(), List.copyOf(ids), List.of());
        }
        if (db.queryForObject("SELECT count(*) FROM rf_flink_dependency_task WHERE status='QUEUED'", Long.class) >= 100) throw bad("任务队列繁忙，请稍后重试");
        String id = UUID.randomUUID().toString();
        try {
            db.update("INSERT INTO rf_flink_dependency_task(id,tenant_id,profile_id,action,status,request_json,progress_json) VALUES (?,NULL,?,?,'QUEUED',?,?)",
                    id, profile.id(), request.action(), write(normalized), write(progress));
        } catch (DuplicateKeyException e) {
            throw new BusinessException(409, "已有平台依赖任务，请等待完成");
        }
        return new Task(id, profile.id(), request.action(), "QUEUED", progress);
    }

    @Scheduled(fixedDelay = 3000)
    public void dispatch() {
        // A crashed process cannot leave the platform task lock forever. Live workers heartbeat while streaming.
        db.update("UPDATE rf_flink_dependency_task SET status='INTERRUPTED',updated_at=CURRENT_TIMESTAMP WHERE status='RUNNING' AND updated_at < CURRENT_TIMESTAMP - INTERVAL '10 minutes'");
        if (workers.isShutdown() || workers.getActiveCount() >= 2) return;
        List<Map<String,Object>> queued = db.queryForList("SELECT id,request_json,progress_json FROM rf_flink_dependency_task WHERE tenant_id IS NULL AND status='QUEUED' ORDER BY created_at LIMIT 2");
        for (var row : queued) {
            String id = (String) row.get("id");
            if (db.update("UPDATE rf_flink_dependency_task SET status='RUNNING',updated_at=CURRENT_TIMESTAMP WHERE id=? AND status='QUEUED'", id) != 1) continue;
            try {
                workers.execute(() -> run(id, (String) row.get("request_json"), (String) row.get("progress_json")));
            } catch (RejectedExecutionException e) {
                db.update("UPDATE rf_flink_dependency_task SET status='QUEUED' WHERE id=? AND status='RUNNING'", id);
            }
        }
    }

    private void run(String id, String requestJson, String progressJson) {
        try {
            Request request = json.readValue(requestJson, Request.class);
            var profile = catalog.require(request.profileId());
            List<Progress> progress = new ArrayList<>(readProgress(progressJson));
            if (request.action().equals("PUBLISH_RUNTIME")) {
                publishRuntime(id, profile, progress);
                return;
            }
            if (request.action().equals("RESTART_RUNTIME")) {
                String result = runtimeControl.restart();
                progress.set(0, new Progress("runtime", "内置 Flink", "SUCCEEDED", 0, result));
                db.update("UPDATE rf_flink_dependency_task SET status='SUCCEEDED',progress_json=?,updated_at=CURRENT_TIMESTAMP WHERE id=? AND status='RUNNING'", write(progress), id);
                return;
            }
            boolean failed = false;
            for (int i = 0; i < progress.size(); i++) {
                final int index = i;
                Progress item = progress.get(i);
                progress.set(i, new Progress(item.id(), item.name(), "RUNNING", 0, ""));
                saveProgress(id, progress);
                long[] lastUpdate = {0};
                LongConsumer heartbeat = bytes -> {
                    if (bytes != Long.MIN_VALUE && System.nanoTime() - lastUpdate[0] < TimeUnit.SECONDS.toNanos(2)) return;
                    lastUpdate[0] = System.nanoTime();
                    Progress current = progress.get(index);
                    progress.set(index, new Progress(current.id(), current.name(), "RUNNING", bytes < 0 ? current.bytes() : bytes, ""));
                    saveProgress(id, progress);
                };
                try {
                    String result;
                    if (request.action().equals("CLEANUP")) {
                        cleanOne(Long.parseLong(item.id()));
                        result = "已清理";
                    } else {
                        var artifact = catalog.requireArtifact(profile, item.id());
                        result = execute(profile, artifact, request.action(), heartbeat);
                    }
                    Progress current = progress.get(i);
                    progress.set(i, new Progress(item.id(), item.name(), "SUCCEEDED", current.bytes(), result));
                } catch (Exception e) {
                    failed = true;
                    progress.set(i, new Progress(item.id(), item.name(), "FAILED", progress.get(i).bytes(), message(e)));
                }
                saveProgress(id, progress);
            }
            db.update("UPDATE rf_flink_dependency_task SET status=?,progress_json=?,updated_at=CURRENT_TIMESTAMP WHERE id=? AND status='RUNNING'",
                    failed ? "FAILED" : "SUCCEEDED", write(progress), id);
        } catch (Exception e) {
            db.update("UPDATE rf_flink_dependency_task SET status='INTERRUPTED',updated_at=CURRENT_TIMESTAMP WHERE id=? AND status='RUNNING'", id);
        }
    }

    private void publishRuntime(String taskId, FlinkDependencyCatalog.Profile profile, List<Progress> progress) {
        int index = 0;
        try {
            StringBuilder manifest = new StringBuilder("rayflow-flink-runtime-v1\t" + profile.flinkVersion() + "\t" + profile.components().size() + "\n");
            List<String[]> publishedResources = new ArrayList<>();
            for (var a : profile.components()) {
                final int i = index;
                progress.set(i, new Progress(a.id(), a.name(), "RUNNING", 0, "校验并准备发布副本"));
                saveProgress(taskId, progress);
                long[] last = {0};
                LongConsumer heartbeat = bytes -> {
                    if (System.nanoTime() - last[0] > TimeUnit.SECONDS.toNanos(2)) {
                        last[0] = System.nanoTime(); saveProgress(taskId, progress);
                    }
                };
                Stored row = latest(profile.id(), a);
                String uri, checksum;
                if (row != null) {
                    verify(row, heartbeat); uri = row.storageUri(); checksum = row.checksum();
                } else {
                    ExistingResource resource = existingResource(profile, a);
                    if (resource != null) {
                        verifyExisting(resource, heartbeat); uri = resource.storageUri(); checksum = resource.checksum();
                    } else {
                        progress.set(i, new Progress(a.id(), a.name(), "RUNNING", 0, "准备并校验官方 JAR"));
                        saveProgress(taskId, progress);
                        execute(profile, a, "PREPARE", heartbeat);
                        row = latest(profile.id(), a);
                        if (row == null) throw bad("依赖准备失败");
                        verify(row, heartbeat); uri = row.storageUri(); checksum = row.checksum();
                    }
                }
                saveProgress(taskId, progress);
                String key = storage.stageRuntime(profile.id(), a.filename(), checksum, uri);
                manifest.append(checksum.substring(7)).append('\t').append(a.filename()).append('\t').append(key).append('\n');
                publishedResources.add(new String[]{a.id(), storage.resourceUri(key), checksum});
                progress.set(i, new Progress(a.id(), a.name(), "SUCCEEDED", 0, "发布副本已校验"));
                saveProgress(taskId, progress);
                index++;
            }
            // Publish the pointer only when the complete immutable bundle has passed verification.
            saveProgress(taskId, progress);
            storage.publishRuntime(profile.id(), manifest.toString());
            for (int i = 0; i < publishedResources.size(); i++) {
                var a = profile.components().get(i);
                // Common artifacts may be reused by multiple Flink lines. Keep each
                // platform registration tied to the profile that published it.
                String name = a.id() + "-" + profile.id();
                String line = profile.flinkVersion().substring(0, profile.flinkVersion().lastIndexOf('.'));
                List<Long> ids = db.queryForList("SELECT id FROM rf_flink_jar_resource WHERE resource_scope='PLATFORM' AND resource_name=? AND resource_version=? AND deleted=0", Long.class, name, a.version());
                if (ids.isEmpty()) db.update("INSERT INTO rf_flink_jar_resource(resource_name,resource_version,compatible_flink_version,storage_uri,checksum,status,purpose,load_target,resource_scope,deleted) VALUES (?,?,?,?,?,'ACTIVE',? ,?,'PLATFORM',0)", name, a.version(), line, publishedResources.get(i)[1], publishedResources.get(i)[2], a.purpose(), a.loadTarget());
                else db.update("UPDATE rf_flink_jar_resource SET storage_uri=?,checksum=?,status='ACTIVE',compatible_flink_version=?,purpose=?,load_target=? WHERE id=?", publishedResources.get(i)[1], publishedResources.get(i)[2], line, a.purpose(), a.loadTarget(), ids.get(0));
            }
            db.update("UPDATE rf_flink_dependency_task SET status='SUCCEEDED',progress_json=?,updated_at=CURRENT_TIMESTAMP WHERE id=? AND status='RUNNING'", write(progress), taskId);
        } catch (Exception e) {
            int i = Math.min(index, progress.size() - 1);
            Progress row = progress.get(i);
            progress.set(i, new Progress(row.id(), row.name(), "FAILED", 0, message(e)));
            db.update("UPDATE rf_flink_dependency_task SET status='FAILED',progress_json=?,updated_at=CURRENT_TIMESTAMP WHERE id=? AND status='RUNNING'", write(progress), taskId);
        }
    }

    private String execute(FlinkDependencyCatalog.Profile profile, FlinkDependencyCatalog.Artifact artifact,
                           String action, LongConsumer heartbeat) throws Exception {
        Stored existing = latest(profile.id(), artifact);
        ExistingResource resource = existing == null && !action.equals("REDOWNLOAD") ? existingResource(profile, artifact) : null;
        if (resource != null) {
            try {
                verifyExisting(resource, heartbeat);
                return action.equals("CHECK") ? "已有资源完整性校验通过" : "已有资源可用，无需重复下载";
            } catch (Exception e) {
                if (!action.equals("PREPARE") || Thread.currentThread().isInterrupted() || e instanceof IllegalStateException) throw e;
            }
        }
        if (action.equals("CHECK")) {
            if (existing == null) throw bad("依赖尚未准备");
            verify(existing, heartbeat);
            return "完整性校验通过";
        }
        if (action.equals("PREPARE") && existing != null) {
            try { verify(existing, heartbeat); return "已存在且校验通过，跳过下载"; }
            catch (Exception e) {
                if (Thread.currentThread().isInterrupted() || e instanceof IllegalStateException) throw e;
                // Fetch a fresh official copy; existing resources and object keys are never repointed.
            }
        }
        try (var download = downloader.download(artifact, heartbeat)) {
            heartbeat.accept(Long.MIN_VALUE);
            String uri = storage.putPlatform(profile.id(), artifact, download);
            heartbeat.accept(Long.MIN_VALUE);
            db.update("""
                    INSERT INTO rf_flink_dependency_artifact(tenant_id,profile_id,component_id,version,storage_uri,checksum,byte_size,status)
                    VALUES (NULL,?,?,?,?,?,?,'READY')
                    ON CONFLICT (profile_id,component_id,version,checksum) WHERE tenant_id IS NULL
                    DO UPDATE SET status='READY',updated_at=CURRENT_TIMESTAMP
                    """, profile.id(), artifact.id(), artifact.version(), uri, download.checksum(), download.size());
            return "下载及官方校验通过";
        }
    }

    private void verify(Stored row, LongConsumer heartbeat) throws Exception {
        if (!storage.platformExists(row.storageUri())) {
            db.update("UPDATE rf_flink_dependency_artifact SET status='MISSING',updated_at=CURRENT_TIMESTAMP WHERE id=? AND tenant_id IS NULL", row.id());
            throw bad("文件缺失，请重新下载");
        }
        String checksum;
        try (InputStream input = storage.readPlatform(row.storageUri())) {
            checksum = FlinkDependencyDownloader.check(input, heartbeat);
        } catch (java.io.IOException e) {
            db.update("UPDATE rf_flink_dependency_artifact SET status='CORRUPT',updated_at=CURRENT_TIMESTAMP WHERE id=? AND tenant_id IS NULL", row.id());
            throw e;
        }
        if (!checksum.equals(row.checksum())) {
            db.update("UPDATE rf_flink_dependency_artifact SET status='CORRUPT',updated_at=CURRENT_TIMESTAMP WHERE id=? AND tenant_id IS NULL", row.id());
            throw bad("文件校验失败，请重新下载");
        }
        db.update("UPDATE rf_flink_dependency_artifact SET status='READY',updated_at=CURRENT_TIMESTAMP WHERE id=? AND tenant_id IS NULL", row.id());
    }

    ExistingResource existingResource(FlinkDependencyCatalog.Profile profile, FlinkDependencyCatalog.Artifact artifact) {
        String name = artifact.id().startsWith("paimon-flink-") && artifact.id().equals("paimon-flink-" + profile.flinkVersion().substring(0, profile.flinkVersion().lastIndexOf('.')))
                ? "paimon-flink" : artifact.id();
        String line = profile.flinkVersion().substring(0, profile.flinkVersion().lastIndexOf('.'));
        List<ExistingResource> rows = db.query("""
                SELECT id,resource_scope,storage_uri,checksum FROM rf_flink_jar_resource
                WHERE deleted=0 AND status='ACTIVE' AND resource_scope='PLATFORM'
                  AND resource_version=? AND compatible_flink_version IN (?,?)
                  AND resource_name IN (?,?,?)
                ORDER BY id DESC
                """, (rs, n) -> new ExistingResource(rs.getLong("id"), rs.getString("resource_scope"), rs.getString("storage_uri"), rs.getString("checksum"), "UNCHECKED", 0),
                artifact.version(), line, profile.flinkVersion(), name, artifact.id(), artifact.id() + "-" + profile.id());
        ExistingResource fallback = null;
        for (var row : rows) {
            ExistingResource inspected;
            try {
                long size = storage.resourceSize(row.storageUri());
                inspected = new ExistingResource(row.id(), row.scope(), row.storageUri(), row.checksum(), size < 0 ? "MISSING" : "PRESENT", Math.max(0, size));
            } catch (Exception e) {
                inspected = new ExistingResource(row.id(), row.scope(), row.storageUri(), row.checksum(), "UNAVAILABLE", 0);
            }
            if (inspected.status().equals("PRESENT")) return inspected;
            if (fallback == null) fallback = inspected;
        }
        return fallback;
    }

    private void verifyExisting(ExistingResource row, LongConsumer heartbeat) throws Exception {
        if (!row.status().equals("PRESENT")) throw bad(row.status().equals("MISSING") ? "已有资源文件缺失，请重新下载" : "无法读取已有资源，请检查制品存储");
        try (InputStream input = storage.readResource(row.storageUri())) {
            String checksum = FlinkDependencyDownloader.check(input, heartbeat);
            if (!checksum.equals(row.checksum())) throw bad("已有资源校验失败，请重新下载");
        }
    }

    private Stored latest(String profile, FlinkDependencyCatalog.Artifact artifact) {
        List<Stored> rows = db.query("SELECT * FROM rf_flink_dependency_artifact WHERE tenant_id IS NULL AND profile_id=? AND component_id=? AND version=? ORDER BY id DESC LIMIT 1",
                this::stored, profile, artifact.id(), artifact.version());
        return rows.isEmpty() ? null : rows.get(0);
    }

    private List<Stored> cleanup() {
        List<Stored> rows = db.query("SELECT * FROM rf_flink_dependency_artifact WHERE tenant_id IS NULL ORDER BY id DESC", this::stored);
        Set<String> current = new HashSet<>();
        for (var p : catalog.profiles()) for (var a : p.components()) current.add(p.id() + "/" + a.id() + "/" + a.version());
        Set<String> latest = new HashSet<>();
        return rows.stream().filter(row -> {
            String coordinate = row.profileId() + "/" + row.componentId() + "/" + row.version();
            boolean newest = latest.add(coordinate);
            return (!current.contains(coordinate) || !newest) && !referenced(row);
        }).limit(100).toList();
    }

    private boolean referenced(Stored row) {
        // Keep even soft-deleted resource objects: snapshots may still contain these URIs.
        return db.queryForObject("SELECT count(*) FROM rf_flink_jar_resource WHERE storage_uri=?", Long.class, row.storageUri()) > 0
                || db.queryForObject("SELECT count(*) FROM rf_job WHERE jar_uri=?", Long.class, row.storageUri()) > 0
                || db.queryForObject("SELECT count(*) FROM rf_job_version WHERE position(? in snapshot_json)>0", Long.class, row.storageUri()) > 0;
    }

    private void cleanOne(long id) throws Exception {
        Stored row = cleanup().stream().filter(a -> a.id() == id).findFirst()
                .orElseThrow(() -> bad("旧包已被引用或清理条件已变化，已跳过"));
        // Recheck all references immediately before deleting; published resources are never cleanup candidates.
        storage.deletePlatform(row.storageUri());
        db.update("DELETE FROM rf_flink_dependency_artifact WHERE id=? AND tenant_id IS NULL", row.id());
    }

    private Stored stored(java.sql.ResultSet rs, int n) throws java.sql.SQLException {
        return new Stored(rs.getLong("id"), rs.getString("profile_id"), rs.getString("component_id"), rs.getString("version"),
                rs.getString("storage_uri"), rs.getString("checksum"), rs.getLong("byte_size"), rs.getString("status"), rs.getTimestamp("created_at").toLocalDateTime());
    }
    private void saveProgress(String id, List<Progress> progress) {
        if (Thread.currentThread().isInterrupted() || db.update("UPDATE rf_flink_dependency_task SET progress_json=?,updated_at=CURRENT_TIMESTAMP WHERE id=? AND status='RUNNING'", write(progress), id) != 1) {
            throw new IllegalStateException("任务已中断，请重新发起");
        }
    }
    private String write(Object value) {
        try { return json.writeValueAsString(value); } catch (Exception e) { throw new IllegalStateException(e); }
    }
    private List<Progress> readProgress(String value) {
        try { return json.readValue(value, new TypeReference<>() { }); } catch (Exception e) { throw new IllegalStateException(e); }
    }
    private static BusinessException bad(String message) { return new BusinessException(400, message); }
    private static String message(Exception e) {
        String text = e.getMessage();
        return text == null ? "操作失败，请重试" : text.substring(0, Math.min(text.length(), 300));
    }
    @PreDestroy public void stop() { workers.shutdownNow(); }
}
