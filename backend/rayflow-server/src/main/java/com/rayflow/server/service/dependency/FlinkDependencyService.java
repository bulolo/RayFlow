package com.rayflow.server.service.dependency;

import com.fasterxml.jackson.core.type.TypeReference;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.rayflow.common.exception.BusinessException;
import com.rayflow.server.service.TenantAccessService;
import io.swagger.v3.oas.annotations.media.Schema;
import jakarta.annotation.PreDestroy;
import org.springframework.dao.DuplicateKeyException;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.io.InputStream;
import java.time.LocalDateTime;
import java.util.*;
import java.util.concurrent.*;
import java.util.function.LongConsumer;
import java.util.stream.Collectors;

@Service
public class FlinkDependencyService {
    @Schema(enumAsRef = true)
    public enum FlinkDependencyAction {
        PUBLISH, PREPARE, CHECK, REDOWNLOAD, CLEANUP, PUBLISH_RUNTIME, RESTART_RUNTIME
    }

    @Schema(name = "FlinkDependencyTaskRequest", requiredProperties = {"profileId", "action"})
    public record Request(String profileId,
                          @Schema(implementation = FlinkDependencyAction.class) String action,
                          List<String> componentIds, List<Long> artifactIds,
                          Map<String, String> componentVersions) {
        public Request(String profileId, String action, List<String> componentIds, List<Long> artifactIds) {
            this(profileId, action, componentIds, artifactIds, Map.of());
        }
    }
    @Schema(name = "FlinkDependencyProgress", requiredProperties = {"id", "name", "status", "bytes", "message"})
    public record Progress(String id, String name, String status, long bytes, String message) { }

    @Schema(requiredProperties = {"id", "profileId", "action", "status", "items"})
    public record FlinkDependencyTask(String id, String profileId,
                                      @Schema(implementation = FlinkDependencyAction.class) String action,
                                      String status, List<Progress> items) { }

    @Schema(name = "FlinkDependencyStoredArtifact", requiredProperties = {
            "id", "profileId", "componentId", "version", "storageUri", "checksum", "byteSize", "status", "createdAt"})
    public record Stored(long id, String profileId, String componentId, String version, String storageUri,
                         String checksum, long byteSize, String status, LocalDateTime createdAt) { }

    @Schema(name = "FlinkDependencyExistingResource", requiredProperties = {"id", "scope", "storageUri", "status", "byteSize"})
    public record ExistingResource(long id, String scope, String storageUri, @Schema(nullable = true) String checksum,
                                   String status, long byteSize) { }

    @Schema(name = "FlinkDependencyComponentState", requiredProperties = {"component", "stored", "published"})
    public record ComponentState(FlinkDependencyCatalog.Artifact component,
                                 Stored stored,
                                 ExistingResource existing,
                                 boolean published,
                                 @Schema(nullable = true) String publishedVersion,
                                 @Schema(nullable = true) String publishedUri,
                                 @Schema(nullable = true) Long resourceId,
                                 @Schema(nullable = true) String resourceUri) { }

    @Schema(name = "FlinkDependencyOverview", requiredProperties = {
            "profiles", "components", "latestTask", "cleanupCandidates", "canManage", "canPublishRuntime", "runtimeStatus"})
    public record Overview(List<FlinkDependencyCatalog.Profile> profiles, List<ComponentState> components,
                           FlinkDependencyTask latestTask, List<Stored> cleanupCandidates,
                           boolean canManage, boolean canPublishRuntime, String runtimeStatus) { }

    private static final Set<String> ACTIONS = Arrays.stream(FlinkDependencyAction.values())
            .map(Enum::name).collect(Collectors.toUnmodifiableSet());
    private static final String INTERRUPT_TASK_SQL = """
            UPDATE rf_flink_dependency_task SET status='INTERRUPTED',
                progress_json=(SELECT COALESCE(jsonb_agg(
                    CASE WHEN action='PUBLISH_RUNTIME' OR item->>'status' IN ('QUEUED','RUNNING')
                    THEN item || jsonb_build_object('status','INTERRUPTED','message',CAST(? AS text))
                    ELSE item END), '[]'::jsonb)::text
                    FROM jsonb_array_elements(progress_json::jsonb) item),
                updated_at=CURRENT_TIMESTAMP WHERE status='RUNNING'
            """;
    private final Set<String> activeTaskIds = ConcurrentHashMap.newKeySet();
    private final JdbcTemplate db;
    private final FlinkDependencyResourceRegistry resources;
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
        this.resources = new FlinkDependencyResourceRegistry(db);
        this.db = db; this.json = json; this.access = access; this.catalog = catalog;
        this.downloader = downloader; this.storage = storage; this.runtimeControl = runtimeControl;
    }

    public Overview overview(String profileId) {
        access.requirePlatformAdmin();
        var profile = catalog.require(profileId);
        Map<String, String> versions = configuredVersions(profile);
        FlinkRuntimeManifest published;
        String runtimeStatus;
        try {
            String manifest = storage.readRuntimeManifest(profile.id());
            published = FlinkRuntimeManifest.parse(manifest, profile);
            runtimeStatus = manifest == null ? "UNPUBLISHED" : "PUBLISHED";
        } catch (Exception e) {
            published = FlinkRuntimeManifest.parse(null, profile);
            runtimeStatus = "UNAVAILABLE";
        }
        final var runtime = published;
        List<ComponentState> components = profile.components().stream().map(base -> {
            var a = base.withVersion(versions.getOrDefault(base.id(), base.version()));
            Stored row = latest(profile.id(), a);
            ExistingResource existing = existingResource(profile, a);
            var entry = runtime.forComponent(profile, a.id());
            var exact = runtime.find(a);
            boolean currentPublished = exact != null && (row == null || Objects.equals(row.checksum(), "sha256:" + exact.checksum()));
            var resource = resources.find(profile, a, row == null ? null : row.checksum());
            return new ComponentState(a, row, existing, currentPublished,
                    entry == null ? null : entry.filename().substring(a.id().length() + 1, entry.filename().length() - 4),
                    entry == null ? null : storage.resourceUri(entry.key()),
                    resource == null ? null : resource.id(), resource == null ? null : resource.storageUri());
        }).toList();
        List<FlinkDependencyTask> tasks = db.query("SELECT * FROM rf_flink_dependency_task WHERE tenant_id IS NULL AND profile_id=? ORDER BY created_at DESC LIMIT 1",
                (rs, n) -> new FlinkDependencyTask(rs.getString("id"), rs.getString("profile_id"), rs.getString("action"),
                        rs.getString("status"), readProgress(rs.getString("progress_json"))), profile.id());
        return new Overview(catalog.profiles(), components, tasks.isEmpty() ? null : tasks.get(0), cleanup(), true, true, runtimeStatus);
    }

    @Transactional
    public FlinkDependencyCatalog.Profile saveProfile(FlinkDependencyCatalog.Profile profile, boolean create) {
        access.requirePlatformAdmin();
        FlinkDependencyCatalog.validate(profile);
        lockCatalog();
        if (db.queryForObject("SELECT count(*) FROM rf_flink_dependency_task WHERE status IN ('QUEUED','RUNNING')", Long.class) > 0)
            throw new BusinessException(409, "依赖任务正在执行，请完成后再修改档案");
        var old = catalog.profiles().stream().filter(p -> p.id().equals(profile.id())).findFirst().orElse(null);
        if (create && old != null) throw new BusinessException(409, "该 Flink 版本线已存在，请编辑已有档案");
        if (!create && old == null) throw bad("依赖档案不存在");
        if (old != null) {
            List<FlinkDependencyCatalog.Artifact> removed = new ArrayList<>();
            for (var a : old.components()) {
                var next = profile.components().stream().filter(c -> c.id().equals(a.id())).findFirst().orElse(null);
                if (next != null && !next.groupId().equals(a.groupId())) throw bad("已有组件的 groupId 不可变更，请添加不同 artifactId 的组件");
                if (next == null) removed.add(a);
            }
            if (!removed.isEmpty()) {
                FlinkRuntimeManifest published;
                try { published = FlinkRuntimeManifest.parse(storage.readRuntimeManifest(old.id()), old); }
                catch (Exception e) { throw bad("无法读取已发布清单，暂不能移除组件"); }
                for (var a : removed) {
                    if (published.containsComponent(old, a.id())
                            || db.queryForObject("SELECT count(*) FROM rf_flink_dependency_artifact WHERE profile_id=? AND component_id=?", Long.class, old.id(), a.id()) > 0)
                        throw bad("组件已有下载或发布记录，不能移除：" + a.id());
                }
            }
        }
        var saved = catalog.save(profile);
        db.update("DELETE FROM rf_flink_dependency_component_config WHERE profile_id=?", profile.id());
        return saved;
    }

    @Transactional
    public void deleteProfile(String profileId) {
        access.requirePlatformAdmin();
        lockCatalog();
        var profile = catalog.require(profileId);
        if (FlinkDependencyCatalog.defaults().stream().anyMatch(p -> p.id().equals(profile.id())))
            throw bad("预置版本线不能删除，可在维护版本与组件中停用");
        if (db.queryForObject("SELECT count(*) FROM rf_flink_dependency_task WHERE status IN ('QUEUED','RUNNING')", Long.class) > 0)
            throw new BusinessException(409, "依赖任务正在执行，请完成后再删除版本线");
        String line = profile.flinkVersion().substring(0, profile.flinkVersion().lastIndexOf('.'));
        if (db.queryForObject("SELECT count(*) FROM rf_flink_dependency_task WHERE profile_id=?", Long.class, profile.id()) > 0
                || db.queryForObject("SELECT count(*) FROM rf_flink_dependency_artifact WHERE profile_id=?", Long.class, profile.id()) > 0
                || db.queryForObject("SELECT count(*) FROM rf_flink_jar_resource WHERE compatible_flink_version IN (?,?) OR compatible_flink_version LIKE ?", Long.class, profile.flinkVersion(), line, line + ".%") > 0
                || db.queryForObject("SELECT count(*) FROM rf_flink_cluster WHERE flink_version IN (?,?) OR flink_version LIKE ?", Long.class, profile.flinkVersion(), line, line + ".%") > 0)
            throw bad("版本线已有任务、依赖资源或运行时记录，请停用并保留历史");
        try {
            if (storage.readRuntimeManifest(profile.id()) != null) throw bad("版本线已有发布清单，请停用并保留历史");
        } catch (BusinessException e) { throw e; }
        catch (Exception e) { throw bad("无法确认发布清单状态，暂不能删除版本线"); }
        db.update("DELETE FROM rf_flink_dependency_component_config WHERE profile_id=?", profile.id());
        if (db.update("DELETE FROM rf_flink_dependency_profile WHERE profile_id=?", profile.id()) != 1)
            throw new BusinessException(409, "版本线已变化，请刷新后重试");
    }

    private void lockCatalog() {
        db.execute("SELECT pg_advisory_xact_lock(138008)");
    }

    public FlinkDependencyTask task(String id) {
        access.requirePlatformAdmin();
        var tasks = db.query("SELECT * FROM rf_flink_dependency_task WHERE id=? AND tenant_id IS NULL",
                (rs, n) -> new FlinkDependencyTask(rs.getString("id"), rs.getString("profile_id"), rs.getString("action"),
                        rs.getString("status"), readProgress(rs.getString("progress_json"))), id);
        if (tasks.isEmpty()) throw new BusinessException(404, "依赖任务不存在");
        return tasks.get(0);
    }

    @Transactional
    public FlinkDependencyTask start(Request request) {
        access.requirePlatformAdmin();
        if (request == null || request.action() == null || !ACTIONS.contains(request.action())) throw bad("不支持的操作");
        var profile = catalog.require(request.profileId());
        if (!profile.available()) throw bad(profile.reason());
        List<String> operationIds = request.componentIds();
        if (Set.of("PUBLISH", "PUBLISH_RUNTIME").contains(request.action()) && (operationIds == null || operationIds.isEmpty()))
            throw bad("请勾选需要发布的组件");
        if (!Set.of("CLEANUP", "RESTART_RUNTIME").contains(request.action())) {
            if (operationIds == null || operationIds.isEmpty()) operationIds = profile.components().stream()
                    .map(FlinkDependencyCatalog.Artifact::id).toList();
            if (operationIds.isEmpty() || operationIds.size() > profile.components().size() || new HashSet<>(operationIds).size() != operationIds.size()) throw bad("组件选择不合法");
            for (String id : operationIds) catalog.requireArtifact(profile, id);
        }
        if (request.componentVersions() != null) {
            for (var entry : request.componentVersions().entrySet()) {
                catalog.requireArtifact(profile, entry.getKey());
                if (!FlinkDependencyCatalog.validVersion(entry.getValue())) {
                    throw bad("依赖版本格式不合法: " + entry.getKey());
                }
            }
        }
        Map<String, String> versions = Set.of("CLEANUP", "RESTART_RUNTIME").contains(request.action())
                ? new HashMap<>() : configuredVersions(profile);
        if (request.componentVersions() != null) {
            for (var entry : request.componentVersions().entrySet()) {
                var component = catalog.requireArtifact(profile, entry.getKey());
                if (!Objects.equals(entry.getValue(), versions.getOrDefault(component.id(), component.version())))
                    throw bad("组件版本与当前配置不一致，请刷新；版本只能在维护版本与组件中修改");
            }
        }
        if (operationIds != null && !Set.of("CLEANUP", "RESTART_RUNTIME").contains(request.action())) {
            versions.keySet().retainAll(new HashSet<>(operationIds));
            for (String componentId : operationIds)
                versions.putIfAbsent(componentId, catalog.requireArtifact(profile, componentId).version());
        }
        List<FlinkDependencyCatalog.Artifact> resolvedComponents = profile.components().stream()
                .map(base -> base.withVersion(versions.getOrDefault(base.id(), base.version()))).toList();
        List<Progress> progress;
        Request normalized;
        if (request.action().equals("CLEANUP")) {
            List<Long> ids = request.artifactIds();
            if (ids == null || ids.isEmpty() || ids.size() > 100 || new HashSet<>(ids).size() != ids.size()) throw bad("请选择待清理的旧包");
            Map<Long, Stored> allowed = new HashMap<>();
            cleanup().forEach(a -> allowed.put(a.id(), a));
            if (!allowed.keySet().containsAll(ids)) throw bad("清理清单已变化，请刷新后重新确认");
            progress = ids.stream().map(id -> new Progress(id.toString(), allowed.get(id).componentId(), "QUEUED", 0, "")).toList();
            normalized = new Request(profile.id(), request.action(), List.of(), List.copyOf(ids), Map.of());
        } else if (request.action().equals("RESTART_RUNTIME")) {
            if (!"PUBLISHED".equals(storage.runtimeStatus(profile.id()))) throw bad("请先准备并发布内置运行时依赖");
            progress = List.of(new Progress("runtime", "内置 Flink", "QUEUED", 0, ""));
            normalized = new Request(profile.id(), request.action(), List.of(), List.of(), Map.of());
        } else {
            List<String> ids = operationIds;
            progress = ids.stream().map(id -> {
                var artifact = resolvedComponents.stream().filter(a -> a.id().equals(id)).findFirst().orElseThrow();
                return new Progress(id, artifact.name() + " " + artifact.version(), "QUEUED", 0, "");
            }).toList();
            normalized = new Request(profile.id(), request.action(), List.copyOf(ids), List.of(), versions);
        }
        lockCatalog();
        if (!catalog.require(profile.id()).equals(profile)) throw new BusinessException(409, "依赖档案已变化，请刷新后重试");
        if (db.queryForObject("SELECT count(*) FROM rf_flink_dependency_task WHERE status='QUEUED'", Long.class) >= 100) throw bad("任务队列繁忙，请稍后重试");
        String id = UUID.randomUUID().toString();
        try {
            db.update("INSERT INTO rf_flink_dependency_task(id,tenant_id,profile_id,action,status,request_json,progress_json) VALUES (?,NULL,?,?,'QUEUED',?,?)",
                    id, profile.id(), request.action(), write(normalized), write(progress));
        } catch (DuplicateKeyException e) {
            throw new BusinessException(409, "已有平台依赖任务，请等待完成");
        }
        return new FlinkDependencyTask(id, profile.id(), request.action(), "QUEUED", progress);
    }

    @Scheduled(fixedDelay = 3000)
    public synchronized void dispatch() {
        if (workers.isShutdown()) return;
        // A crashed process cannot leave the platform task lock forever. Live workers heartbeat while streaming.
        db.update(INTERRUPT_TASK_SQL + " AND updated_at < CURRENT_TIMESTAMP - INTERVAL '2 minutes'",
                "任务心跳超时，可能因服务中断而停止，请重新发起");
        if (workers.getActiveCount() >= 2) return;
        List<Map<String,Object>> queued = db.queryForList("SELECT id,request_json,progress_json FROM rf_flink_dependency_task WHERE tenant_id IS NULL AND status='QUEUED' ORDER BY created_at LIMIT 2");
        for (var row : queued) {
            String id = (String) row.get("id");
            if (db.update("UPDATE rf_flink_dependency_task SET status='RUNNING',updated_at=CURRENT_TIMESTAMP WHERE id=? AND status='QUEUED'", id) != 1) continue;
            try {
                activeTaskIds.add(id);
                workers.execute(() -> {
                    try { run(id, (String) row.get("request_json"), (String) row.get("progress_json")); }
                    finally { activeTaskIds.remove(id); }
                });
            } catch (RejectedExecutionException e) {
                activeTaskIds.remove(id);
                db.update("UPDATE rf_flink_dependency_task SET status='QUEUED' WHERE id=? AND status='RUNNING'", id);
            }
        }
    }

    private void run(String id, String requestJson, String progressJson) {
        boolean restartAction = false;
        try {
            Request request = json.readValue(requestJson, Request.class);
            restartAction = "RESTART_RUNTIME".equals(request.action());
            var profile = catalog.require(request.profileId());
            Map<String, String> versions = request.componentVersions() == null || request.componentVersions().isEmpty()
                    ? configuredVersions(profile) : request.componentVersions();
            List<FlinkDependencyCatalog.Artifact> resolvedComponents = profile.components().stream()
                    .map(base -> base.withVersion(versions.getOrDefault(base.id(), base.version()))).toList();
            List<Progress> progress = new ArrayList<>(readProgress(progressJson));
            if (request.action().equals("PUBLISH_RUNTIME")) {
                publishRuntime(id, profile, resolvedComponents.stream().filter(a -> request.componentIds().contains(a.id())).toList(), progress);
                return;
            }
            if (request.action().equals("RESTART_RUNTIME")) {
                String manifest = storage.readRuntimeManifest(profile.id());
                if (manifest == null) throw new IllegalStateException("启动清单不存在，未执行重启");
                FlinkRuntimeManifest.parse(manifest, profile);
                String manifestHash = java.util.HexFormat.of().formatHex(java.security.MessageDigest.getInstance("SHA-256")
                        .digest(manifest.getBytes(java.nio.charset.StandardCharsets.UTF_8)));
                String[] header = manifest.lines().findFirst().orElseThrow().split("\\t");
                String minimumVersion = profile.minimumFlinkVersion();
                if (header.length == 4 && BuiltinFlinkRuntimeControl.compareVersions(header[3], minimumVersion) > 0) minimumVersion = header[3];
                String result = runtimeControl.restart(profile.id(), manifestHash, minimumVersion, message -> {
                    progress.set(0, new Progress("runtime", "内置 Flink", "RUNNING", 0, message));
                    saveProgress(id, progress);
                });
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
                        var artifact = resolvedComponents.stream().filter(a -> a.id().equals(item.id())).findFirst()
                                .orElseThrow(() -> bad("任务组件不存在"));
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
            if (restartAction && !(e instanceof InterruptedException)) {
                var failed = List.of(new Progress("runtime", "内置 Flink", "FAILED", 0, message(e)));
                db.update("UPDATE rf_flink_dependency_task SET status='FAILED',progress_json=?,updated_at=CURRENT_TIMESTAMP WHERE id=? AND status='RUNNING'", write(failed), id);
            } else {
                if (e instanceof InterruptedException) Thread.currentThread().interrupt();
                db.update(INTERRUPT_TASK_SQL + " AND id=?", "任务执行中断：" + message(e), id);
            }
        }
    }

    private void publishRuntime(String taskId, FlinkDependencyCatalog.Profile profile,
                                List<FlinkDependencyCatalog.Artifact> components, List<Progress> progress) {
        int index = 0;
        try {
            String previousManifest = storage.readRuntimeManifest(profile.id());
            var manifest = FlinkRuntimeManifest.parse(previousManifest, profile);
            if (previousManifest == null && !new HashSet<>(components.stream().map(FlinkDependencyCatalog.Artifact::id).toList())
                    .containsAll(profile.components().stream().map(FlinkDependencyCatalog.Artifact::id).toList())) {
                throw bad("首次发布必须勾选当前版本线全部组件，建立完整清单；后续可按需增量发布。已有有效文件会复用。");
            }
            for (var a : components) {
                final int i = index;
                progress.set(i, new Progress(a.id(), a.name(), "RUNNING", 0, "校验并准备发布副本"));
                saveProgress(taskId, progress);
                long[] last = {0};
                LongConsumer heartbeat = bytes -> {
                    if (System.nanoTime() - last[0] > TimeUnit.SECONDS.toNanos(2)) {
                        last[0] = System.nanoTime(); saveProgress(taskId, progress);
                    }
                };
                var published = manifest.find(a);
                Stored row = latest(profile.id(), a);
                if (published != null && (row == null || Objects.equals(row.checksum(), "sha256:" + published.checksum()))
                        && storage.resourceSize(storage.resourceUri(published.key())) > 0) {
                    progress.set(i, new Progress(a.id(), a.name(), "SUCCEEDED", 0, "复用已发布版本，无需重新下载或发布副本"));
                    saveProgress(taskId, progress);
                    index++;
                    continue;
                }
                execute(profile, a, "PREPARE", heartbeat);
                row = latest(profile.id(), a);
                String uri, checksum;
                if (row != null) {
                    uri = row.storageUri(); checksum = row.checksum();
                } else {
                    ExistingResource resource = existingResource(profile, a);
                    if (resource == null || !resource.status().equals("PRESENT")) throw bad("依赖准备失败");
                    uri = resource.storageUri(); checksum = resource.checksum();
                }
                saveProgress(taskId, progress);
                String key = storage.stageRuntime(profile.id(), a.filename(), checksum, uri);
                manifest.replace(profile, a, new FlinkRuntimeManifest.Entry(checksum.substring(7), a.filename(), key));
                progress.set(i, new Progress(a.id(), a.name(), "SUCCEEDED", 0, "发布副本已校验"));
                saveProgress(taskId, progress);
                index++;
            }
            // Publish the pointer only when the complete immutable bundle has passed verification.
            saveProgress(taskId, progress);
            storage.publishRuntime(profile.id(), manifest.render(profile));
            db.update("UPDATE rf_flink_dependency_task SET status='SUCCEEDED',progress_json=?,updated_at=CURRENT_TIMESTAMP WHERE id=? AND status='RUNNING'", write(progress), taskId);
        } catch (Exception e) {
            int i = Math.min(index, progress.size() - 1);
            for (int j = 0; j < progress.size(); j++) {
                Progress item = progress.get(j);
                progress.set(j, new Progress(item.id(), item.name(), "FAILED", item.bytes(), j == i ? message(e)
                        : "本次清单未发布，请重试本次所选组件；已准备文件会复用"));
            }
            db.update("UPDATE rf_flink_dependency_task SET status='FAILED',progress_json=?,updated_at=CURRENT_TIMESTAMP WHERE id=? AND status='RUNNING'", write(progress), taskId);
        }
    }

    private String execute(FlinkDependencyCatalog.Profile profile, FlinkDependencyCatalog.Artifact artifact,
                           String action, LongConsumer heartbeat) throws Exception {
        if (action.equals("PUBLISH")) return publishResource(profile, artifact, heartbeat);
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
            if (existing == null) {
                var published = FlinkRuntimeManifest.parse(storage.readRuntimeManifest(profile.id()), profile).find(artifact);
                if (published == null) throw bad("依赖尚未准备");
                try (InputStream input = storage.readResource(storage.resourceUri(published.key()))) {
                    if (!FlinkDependencyDownloader.check(input, heartbeat).equals("sha256:" + published.checksum()))
                        throw bad("已发布文件校验失败，请重新下载并发布");
                }
                return "已发布文件完整性校验通过";
            }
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

    private String publishResource(FlinkDependencyCatalog.Profile profile, FlinkDependencyCatalog.Artifact artifact,
                                   LongConsumer heartbeat) throws Exception {
        Stored row = latest(profile.id(), artifact);
        var registered = resources.find(profile, artifact, row == null ? null : row.checksum());
        if (registered != null) {
            try (InputStream input = storage.readResource(registered.storageUri())) {
                if (Objects.equals(registered.checksum(), FlinkDependencyDownloader.check(input, heartbeat)))
                    return "资源中心已有相同文件，复用资源 #" + registered.id();
            } catch (java.io.IOException e) {
                if (Thread.currentThread().isInterrupted()) throw e;
            }
            throw bad("已有资源文件缺失或校验失败，请修复存储后重试；已有作业引用未修改");
        }
        FlinkRuntimeManifest.Entry published = null;
        if (row == null) {
            try {
                published = FlinkRuntimeManifest.parse(storage.readRuntimeManifest(profile.id()), profile).find(artifact);
            } catch (IllegalStateException ignored) {
                // A malformed optional runtime manifest must not block resource-center publication.
                // PREPARE below obtains and verifies the component independently.
            }
        }
        String uri, checksum;
        if (row == null && published != null) {
            uri = storage.resourceUri(published.key());
            checksum = "sha256:" + published.checksum();
        } else {
            execute(profile, artifact, "PREPARE", heartbeat);
            row = latest(profile.id(), artifact);
            if (row != null) {
                uri = row.storageUri(); checksum = row.checksum();
            } else {
                var existing = existingResource(profile, artifact);
                if (existing == null || !"PRESENT".equals(existing.status())) throw bad("依赖准备失败");
                uri = existing.storageUri(); checksum = existing.checksum();
            }
        }
        // The published resource uses an immutable, verified copy outside the download cleanup prefix.
        String key = storage.stageComponent(profile.id(), artifact.filename(), checksum, uri);
        var resource = resources.register(profile, artifact, storage.resourceUri(key), checksum);
        return "已发布到资源中心 #" + resource.id() + "，可在作业中选择";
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
        boolean knownCoordinates = FlinkDependencyCatalog.isDefaultArtifact(artifact.id(), artifact.groupId());
        List<ExistingResource> rows = new ArrayList<>();
        var registered = resources.find(profile, artifact, null);
        if (registered != null) rows.add(new ExistingResource(registered.id(), "PLATFORM", registered.storageUri(), registered.checksum(), "UNCHECKED", 0));
        String name = artifact.id().startsWith("paimon-flink-") && artifact.id().equals("paimon-flink-" + profile.flinkVersion().substring(0, profile.flinkVersion().lastIndexOf('.')))
                ? "paimon-flink" : artifact.id();
        String line = profile.flinkVersion().substring(0, profile.flinkVersion().lastIndexOf('.'));
        if (knownCoordinates) rows.addAll(db.query("""
                SELECT id,resource_scope,storage_uri,checksum FROM rf_flink_jar_resource
                WHERE deleted=0 AND status='ACTIVE' AND resource_scope='PLATFORM'
                  AND resource_version=? AND (compatible_flink_version IN (?,?) OR compatible_flink_version LIKE ?)
                  AND resource_name IN (?,?,?)
                ORDER BY id DESC
                """, (rs, n) -> new ExistingResource(rs.getLong("id"), rs.getString("resource_scope"), rs.getString("storage_uri"), rs.getString("checksum"), "UNCHECKED", 0),
                artifact.version(), line, profile.flinkVersion(), line + ".%", name, artifact.id(), artifact.id() + "-" + profile.id()));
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
        List<Stored> rows = db.query("SELECT * FROM rf_flink_dependency_artifact WHERE tenant_id IS NULL AND profile_id=? AND component_id=? AND version=? ORDER BY updated_at DESC,id DESC LIMIT 1",
                this::stored, profile, artifact.id(), artifact.version());
        return rows.isEmpty() ? null : rows.get(0);
    }

    private Map<String, String> configuredVersions(FlinkDependencyCatalog.Profile profile) {
        Map<String, String> result = new HashMap<>();
        db.query("SELECT component_id,version FROM rf_flink_dependency_component_config WHERE profile_id=?",
                (org.springframework.jdbc.core.RowCallbackHandler) rs -> {
                    result.put(rs.getString("component_id"), rs.getString("version"));
                }, profile.id());
        return result;
    }

    private List<Stored> cleanup() {
        List<Stored> rows = db.query("SELECT * FROM rf_flink_dependency_artifact WHERE tenant_id IS NULL ORDER BY updated_at DESC,id DESC", this::stored);
        Set<String> current = new HashSet<>();
        for (var p : catalog.profiles()) {
            var configured = configuredVersions(p);
            for (var a : p.components()) current.add(p.id() + "/" + a.id() + "/" + configured.getOrDefault(a.id(), a.version()));
        }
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
    @PreDestroy
    public synchronized void stop() {
        // Only finish tasks claimed by this process; other replicas may still be working.
        var owned = List.copyOf(activeTaskIds);
        workers.shutdownNow();
        for (String id : owned) {
            db.update(INTERRUPT_TASK_SQL + " AND id=?", "服务停止，任务已中断；已有文件保留，请重新发起", id);
        }
    }
}
