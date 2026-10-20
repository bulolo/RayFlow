package main

import (
	"archive/zip"
	"bytes"
	"context"
	"crypto/sha256"
	"encoding/base64"
	"encoding/hex"
	"encoding/json"
	"fmt"
	"io"
	"log"
	"net/http"
	"os"
	"os/exec"
	"path/filepath"
	"regexp"
	"strconv"
	"strings"
	"sync"
	"sync/atomic"
	"time"
)

// ──────────────────────────────────────────────
// Data models
// ──────────────────────────────────────────────

type BuildRequest struct {
	TaskID             string          `json:"taskId"`
	RegistryAuthority  string          `json:"registryAuthority"`
	NamespaceName      string          `json:"namespaceName"`
	Username           string          `json:"username"`
	Password           string          `json:"password"`
	JobType            string          `json:"jobType"`
	SQLContent         string          `json:"sqlContent"`
	JobID              int64           `json:"jobId"`
	JobName            string          `json:"jobName"`
	VersionNo          int             `json:"versionNo"`
	FlinkBaseImage     string          `json:"flinkBaseImage"`
	RunnerJarBase64    string          `json:"runnerJarBase64"`
	MainJarDownloadURL string          `json:"mainJarDownloadUrl"`
	MainJarChecksum    string          `json:"mainJarChecksum"`
	DependencyJars     []DependencyJar `json:"dependencyJars"`
	InsecureRegistry   bool            `json:"insecureRegistry"`
	BuildProxy         string          `json:"buildProxy"`
	BuildkitImage      string          `json:"buildkitImage"`
}

type DependencyJar struct {
	FileName        string `json:"fileName"`
	LoadTarget      string `json:"loadTarget"`
	PluginDirectory string `json:"pluginDirectory"`
	DownloadURL     string `json:"downloadUrl"`
	Checksum        string `json:"checksum"`
}

type UdfBuildRequest struct {
	ClassName    string `json:"className"`
	SourceCode   string `json:"sourceCode"`
	FlinkVersion string `json:"flinkVersion"`
}

type TaskStatus struct {
	TaskID      string `json:"taskId"`
	Status      string `json:"status"` // PENDING | RUNNING | SUCCEEDED | FAILED
	ImageURI    string `json:"imageUri,omitempty"`
	ImageDigest string `json:"imageDigest,omitempty"`
	Log         string `json:"log,omitempty"`
	StartedAt   string `json:"startedAt,omitempty"`
	FinishedAt  string `json:"finishedAt,omitempty"`
	mu          *sync.RWMutex
}

type ImageRefConfig struct {
	Ref       string
	Registry  string
	Insecure  bool
	HasScheme bool
}

const (
	maxBuildRequestBytes int64 = 32 * 1024 * 1024
	maxJarBytes          int64 = 256 * 1024 * 1024
	maxBuildLogBytes           = 512 * 1024
)

var javaClassNamePattern = regexp.MustCompile(`^[A-Za-z_$][A-Za-z0-9_$]*(\.[A-Za-z_$][A-Za-z0-9_$]*)+$`)
var safeFlinkVersionPattern = regexp.MustCompile(`^2\.[0-9]+\.[0-9]+$`)

// ──────────────────────────────────────────────
// In-memory task store
// ──────────────────────────────────────────────

var tasks sync.Map // taskId -> *TaskStatus
var buildSlots = make(chan struct{}, positiveEnvInt("WORKER_BUILD_CONCURRENCY", 1))
var udfBuildSlots = make(chan struct{}, positiveEnvInt("WORKER_UDF_BUILD_CONCURRENCY", 1))
var queuedBuilds atomic.Int64
var dockerAuthMu sync.Mutex
var dockerdMu sync.Mutex

func positiveEnvInt(name string, fallback int) int {
	if parsed, err := strconv.Atoi(strings.TrimSpace(os.Getenv(name))); err == nil && parsed > 0 {
		return parsed
	}
	return fallback
}

func normalizeImageRef(value string) string {
	trimmed := strings.TrimSpace(value)
	if trimmed == "" || strings.ContainsAny(trimmed, " \n\r\t") {
		return ""
	}
	return trimmed
}

func parseImageRefConfig(value string) ImageRefConfig {
	trimmed := strings.TrimSpace(value)
	config := ImageRefConfig{}
	switch {
	case strings.HasPrefix(strings.ToLower(trimmed), "http://"):
		config.Insecure = true
		config.HasScheme = true
		trimmed = trimmed[len("http://"):]
	case strings.HasPrefix(strings.ToLower(trimmed), "https://"):
		config.HasScheme = true
		trimmed = trimmed[len("https://"):]
	}
	config.Ref = normalizeImageRef(trimmed)
	config.Registry = registryAuthorityFromImageRef(config.Ref)
	return config
}

func registryAuthorityFromImageRef(imageRef string) string {
	normalized := normalizeImageRef(imageRef)
	if normalized == "" {
		return ""
	}
	firstPart := normalized
	if slash := strings.Index(firstPart, "/"); slash >= 0 {
		firstPart = firstPart[:slash]
	}
	if strings.Contains(firstPart, ".") || strings.Contains(firstPart, ":") || firstPart == "localhost" {
		return firstPart
	}
	return ""
}

func tryQueueBuild(req BuildRequest, task *TaskStatus) (queued bool, duplicate bool) {
	maxQueued := int64(positiveEnvInt("WORKER_BUILD_QUEUE_SIZE", 20))
	if queuedBuilds.Add(1) > maxQueued {
		queuedBuilds.Add(-1)
		return false, false
	}
	if _, loaded := tasks.LoadOrStore(task.TaskID, task); loaded {
		queuedBuilds.Add(-1)
		return false, true
	}
	persistTaskSnapshot(snapshotTask(task))
	go func() {
		defer queuedBuilds.Add(-1)
		buildSlots <- struct{}{}
		defer func() { <-buildSlots }()
		runBuild(req, task)
	}()
	return true, false
}

func taskStateDir() string {
	if value := strings.TrimSpace(os.Getenv("WORKER_STATE_DIR")); value != "" {
		return value
	}
	return "/var/lib/rayflow-worker/tasks"
}

func validTaskID(taskID string) bool {
	if taskID == "" || len(taskID) > 128 {
		return false
	}
	for _, char := range taskID {
		if (char >= 'a' && char <= 'z') || (char >= 'A' && char <= 'Z') ||
			(char >= '0' && char <= '9') || char == '-' || char == '_' || char == '.' {
			continue
		}
		return false
	}
	return true
}

func taskRetention() time.Duration {
	hours := 168
	if value := strings.TrimSpace(os.Getenv("WORKER_TASK_RETENTION_HOURS")); value != "" {
		if parsed, err := strconv.Atoi(value); err == nil && parsed > 0 {
			hours = parsed
		}
	}
	return time.Duration(hours) * time.Hour
}

func snapshotTask(t *TaskStatus) TaskStatus {
	ensureTaskMutex(t)
	t.mu.RLock()
	defer t.mu.RUnlock()
	return TaskStatus{
		TaskID: t.TaskID, Status: t.Status, ImageURI: t.ImageURI, ImageDigest: t.ImageDigest,
		Log: t.Log, StartedAt: t.StartedAt, FinishedAt: t.FinishedAt,
	}
}

func ensureTaskMutex(t *TaskStatus) {
	if t.mu == nil {
		t.mu = &sync.RWMutex{}
	}
}

func persistTaskSnapshot(task TaskStatus) {
	if err := os.MkdirAll(taskStateDir(), 0700); err != nil {
		log.Printf("[worker] failed to create task state directory: %v", err)
		return
	}
	payload, err := json.Marshal(task)
	if err != nil {
		log.Printf("[worker] failed to encode task state %s: %v", task.TaskID, err)
		return
	}
	path := filepath.Join(taskStateDir(), task.TaskID+".json")
	tmp := path + ".tmp"
	if err := os.WriteFile(tmp, payload, 0600); err != nil {
		log.Printf("[worker] failed to persist task state %s: %v", task.TaskID, err)
		return
	}
	if err := os.Rename(tmp, path); err != nil {
		log.Printf("[worker] failed to commit task state %s: %v", task.TaskID, err)
	}
}

func storeTask(t *TaskStatus) {
	ensureTaskMutex(t)
	tasks.Store(t.TaskID, t)
	persistTaskSnapshot(snapshotTask(t))
}

func updateTask(t *TaskStatus, update func(*TaskStatus)) {
	ensureTaskMutex(t)
	t.mu.Lock()
	update(t)
	snapshot := TaskStatus{
		TaskID: t.TaskID, Status: t.Status, ImageURI: t.ImageURI, ImageDigest: t.ImageDigest,
		Log: t.Log, StartedAt: t.StartedAt, FinishedAt: t.FinishedAt,
	}
	t.mu.Unlock()
	persistTaskSnapshot(snapshot)
}

func loadTask(id string) (*TaskStatus, bool) {
	v, ok := tasks.Load(id)
	if !ok {
		return nil, false
	}
	return v.(*TaskStatus), true
}

func loadPersistedTasks() {
	if err := os.MkdirAll(taskStateDir(), 0700); err != nil {
		log.Printf("[worker] failed to create task state directory: %v", err)
		return
	}
	entries, err := os.ReadDir(taskStateDir())
	if err != nil {
		if !os.IsNotExist(err) {
			log.Printf("[worker] failed to read persisted tasks: %v", err)
		}
		return
	}
	for _, entry := range entries {
		if entry.IsDir() || !strings.HasSuffix(entry.Name(), ".json") {
			continue
		}
		payload, err := os.ReadFile(filepath.Join(taskStateDir(), entry.Name()))
		if err != nil {
			continue
		}
		var task TaskStatus
		if json.Unmarshal(payload, &task) != nil || task.TaskID == "" {
			continue
		}
		ensureTaskMutex(&task)
		if task.Status == "PENDING" || task.Status == "RUNNING" {
			task.Status = "FAILED"
			task.FinishedAt = time.Now().UTC().Format(time.RFC3339)
			task.Log = truncateLog(task.Log+"\n[worker] build interrupted by worker restart", maxBuildLogBytes)
		}
		taskCopy := task
		tasks.Store(task.TaskID, &taskCopy)
		persistTaskSnapshot(task)
	}
}

func cleanupExpiredTasks(now time.Time) {
	retention := taskRetention()
	tasks.Range(func(key, value any) bool {
		task, ok := value.(*TaskStatus)
		if !ok {
			return true
		}
		snapshot := snapshotTask(task)
		if snapshot.Status == "PENDING" || snapshot.Status == "RUNNING" || snapshot.FinishedAt == "" {
			return true
		}
		finishedAt, err := time.Parse(time.RFC3339, snapshot.FinishedAt)
		if err != nil || now.Sub(finishedAt) < retention {
			return true
		}
		tasks.Delete(key)
		if err := os.Remove(filepath.Join(taskStateDir(), snapshot.TaskID+".json")); err != nil && !os.IsNotExist(err) {
			log.Printf("[worker] failed to remove expired task state %s: %v", snapshot.TaskID, err)
		}
		return true
	})
}

// ──────────────────────────────────────────────
// HTTP handlers
// ──────────────────────────────────────────────

func handleHealth(w http.ResponseWriter, r *http.Request) {
	w.Header().Set("Content-Type", "application/json")
	_, _ = w.Write([]byte(`{"status":"ok"}`))
}

func handleBuild(w http.ResponseWriter, r *http.Request) {
	if r.Method != http.MethodPost {
		http.Error(w, "method not allowed", http.StatusMethodNotAllowed)
		return
	}
	body, err := io.ReadAll(io.LimitReader(r.Body, maxBuildRequestBytes+1))
	if err != nil {
		http.Error(w, "failed to read body: "+err.Error(), http.StatusBadRequest)
		return
	}
	if int64(len(body)) > maxBuildRequestBytes {
		http.Error(w, "build request exceeds 32 MiB", http.StatusRequestEntityTooLarge)
		return
	}
	var req BuildRequest
	if err := json.Unmarshal(body, &req); err != nil {
		http.Error(w, "invalid JSON: "+err.Error(), http.StatusBadRequest)
		return
	}
	if req.JobType == "" {
		req.JobType = "SQL"
	}
	if !validTaskID(req.TaskID) || req.RegistryAuthority == "" {
		http.Error(w, "missing required fields", http.StatusBadRequest)
		return
	}
	if strings.EqualFold(req.JobType, "SQL") && (req.SQLContent == "" || req.RunnerJarBase64 == "") {
		http.Error(w, "missing sql build fields", http.StatusBadRequest)
		return
	}
	if strings.EqualFold(req.JobType, "JAR") && req.MainJarDownloadURL == "" {
		http.Error(w, "missing jar build fields", http.StatusBadRequest)
		return
	}
	task := &TaskStatus{TaskID: req.TaskID, Status: "PENDING", StartedAt: time.Now().UTC().Format(time.RFC3339)}
	queued, duplicate := tryQueueBuild(req, task)
	if duplicate {
		http.Error(w, "task already exists", http.StatusConflict)
		return
	}
	if !queued {
		http.Error(w, "build queue is full", http.StatusTooManyRequests)
		return
	}
	w.Header().Set("Content-Type", "application/json")
	w.WriteHeader(http.StatusAccepted)
	snapshot := snapshotTask(task)
	_ = json.NewEncoder(w).Encode(snapshot)
}

func handleUdfBuild(w http.ResponseWriter, r *http.Request) {
	if r.Method != http.MethodPost {
		http.Error(w, "method not allowed", http.StatusMethodNotAllowed)
		return
	}
	body, err := io.ReadAll(io.LimitReader(r.Body, 512*1024+1))
	if err != nil || len(body) > 512*1024 {
		http.Error(w, "UDF build request exceeds 512 KiB", http.StatusRequestEntityTooLarge)
		return
	}
	var req UdfBuildRequest
	if err := json.Unmarshal(body, &req); err != nil {
		http.Error(w, "invalid JSON: "+err.Error(), http.StatusBadRequest)
		return
	}
	if len(req.ClassName) > 240 || !javaClassNamePattern.MatchString(req.ClassName) || strings.TrimSpace(req.SourceCode) == "" || len(req.SourceCode) > 256*1024 {
		http.Error(w, "className must be fully qualified and sourceCode must be non-empty and at most 256 KiB", http.StatusBadRequest)
		return
	}
	select {
	case udfBuildSlots <- struct{}{}:
		defer func() { <-udfBuildSlots }()
	default:
		http.Error(w, "UDF build capacity is full; retry later", http.StatusTooManyRequests)
		return
	}
	jar, buildLog, err := compileUdf(req)
	if err != nil {
		w.Header().Set("Content-Type", "text/plain; charset=utf-8")
		w.WriteHeader(http.StatusUnprocessableEntity)
		_, _ = io.WriteString(w, buildLog)
		return
	}
	w.Header().Set("Content-Type", "application/java-archive")
	w.Header().Set("Content-Disposition", "attachment; filename=udf.jar")
	_, _ = w.Write(jar)
}

func compileUdf(req UdfBuildRequest) ([]byte, string, error) {
	workDir, err := os.MkdirTemp("", "rayflow-udf-")
	if err != nil {
		return nil, "failed to create build directory: " + err.Error(), err
	}
	defer os.RemoveAll(workDir)
	classParts := strings.Split(req.ClassName, ".")
	className := classParts[len(classParts)-1]
	packageName := strings.Join(classParts[:len(classParts)-1], ".")
	sourceDir := filepath.Join(workDir, "src", "main", "java", filepath.FromSlash(strings.ReplaceAll(packageName, ".", "/")))
	if err := os.MkdirAll(sourceDir, 0700); err != nil {
		return nil, "failed to create source directory: " + err.Error(), err
	}
	sourcePath := filepath.Join(sourceDir, className+".java")
	if err := os.WriteFile(sourcePath, []byte(req.SourceCode), 0600); err != nil {
		return nil, "failed to write source file: " + err.Error(), err
	}
	flinkVersion := strings.TrimSpace(req.FlinkVersion)
	if flinkVersion == "" {
		flinkVersion = strings.TrimSpace(os.Getenv("WORKER_UDF_FLINK_VERSION"))
	}
	if flinkVersion == "" {
		flinkVersion = "2.2.1"
	}
	if !safeFlinkVersionPattern.MatchString(flinkVersion) {
		return nil, "invalid WORKER_UDF_FLINK_VERSION", fmt.Errorf("invalid Flink version")
	}
	pom := fmt.Sprintf(`<?xml version="1.0" encoding="UTF-8"?>
<project xmlns="http://maven.apache.org/POM/4.0.0" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance" xsi:schemaLocation="http://maven.apache.org/POM/4.0.0 https://maven.apache.org/xsd/maven-4.0.0.xsd">
  <modelVersion>4.0.0</modelVersion><groupId>com.rayflow.udf</groupId><artifactId>user-udf</artifactId><version>1.0.0</version>
  <properties><maven.compiler.release>17</maven.compiler.release><project.build.sourceEncoding>UTF-8</project.build.sourceEncoding></properties>
  <dependencies><dependency><groupId>org.apache.flink</groupId><artifactId>flink-table-common</artifactId><version>%s</version><scope>provided</scope></dependency></dependencies>
  <build><plugins><plugin><groupId>org.apache.maven.plugins</groupId><artifactId>maven-compiler-plugin</artifactId><version>3.13.0</version><configuration><release>17</release><proc>none</proc></configuration></plugin><plugin><groupId>org.apache.maven.plugins</groupId><artifactId>maven-jar-plugin</artifactId><version>3.4.2</version></plugin></plugins></build>
</project>`, flinkVersion)
	if err := os.WriteFile(filepath.Join(workDir, "pom.xml"), []byte(pom), 0600); err != nil {
		return nil, "failed to write Maven project: " + err.Error(), err
	}
	ctx, cancel := context.WithTimeout(context.Background(), 3*time.Minute)
	defer cancel()
	args := []string{"run", "--rm"}
	platform := strings.TrimSpace(os.Getenv("WORKER_UDF_BUILD_PLATFORM"))
	if platform == "" {
		platform = "linux/amd64"
	}
	args = append(args, "--platform", platform)
	args = append(args, "--network", "bridge", "--memory", "768m", "--cpus", "1", "--pids-limit", "128", "--security-opt", "no-new-privileges", "--cap-drop", "ALL", "-v", workDir+":/workspace", "-w", "/workspace", "maven:3.9.9-eclipse-temurin-17-alpine", "mvn", "-B", "-ntp", "-q", "-DskipTests", "package")
	cmd := exec.CommandContext(ctx, "docker", args...)
	output, err := cmd.CombinedOutput()
	buildLog := truncateLog(string(output), maxBuildLogBytes)
	if err != nil {
		if ctx.Err() == context.DeadlineExceeded {
			buildLog += "\nUDF compilation exceeded the 3 minute limit."
		}
		return nil, buildLog, fmt.Errorf("UDF compilation failed: %w", err)
	}
	jarPath := filepath.Join(workDir, "target", "user-udf-1.0.0.jar")
	jar, err := os.ReadFile(jarPath)
	if err != nil {
		return nil, buildLog + "\ncompiled JAR artifact was not found", err
	}
	if len(jar) == 0 || len(jar) > 64*1024*1024 {
		return nil, buildLog + "\ncompiled JAR is empty or exceeds 64 MiB", fmt.Errorf("invalid UDF JAR size")
	}
	expectedClass := strings.ReplaceAll(req.ClassName, ".", "/") + ".class"
	archive, err := zip.NewReader(bytes.NewReader(jar), int64(len(jar)))
	if err != nil {
		return nil, buildLog + "\ncompiled JAR is not a valid ZIP archive", err
	}
	for _, entry := range archive.File {
		if entry.Name == expectedClass {
			return jar, buildLog, nil
		}
	}
	return nil, buildLog + "\ncompiled source does not define the requested class " + req.ClassName, fmt.Errorf("requested class not found in artifact")
}

func handleGetTask(w http.ResponseWriter, r *http.Request) {
	if r.Method != http.MethodGet {
		http.Error(w, "method not allowed", http.StatusMethodNotAllowed)
		return
	}
	parts := strings.Split(strings.TrimPrefix(r.URL.Path, "/api/tasks/"), "/")
	taskID := parts[0]
	if !validTaskID(taskID) {
		http.Error(w, "missing taskId", http.StatusBadRequest)
		return
	}
	task, ok := loadTask(taskID)
	if !ok {
		http.Error(w, "task not found", http.StatusNotFound)
		return
	}
	w.Header().Set("Content-Type", "application/json")
	snapshot := snapshotTask(task)
	_ = json.NewEncoder(w).Encode(snapshot)
}

// ──────────────────────────────────────────────
// Build logic
// ──────────────────────────────────────────────

func runBuild(req BuildRequest, task *TaskStatus) {
	updateTask(task, func(current *TaskStatus) { current.Status = "RUNNING" })

	var logBuf strings.Builder
	appendLog := func(msg string) {
		logBuf.WriteString(msg)
		logBuf.WriteString("\n")
		updateTask(task, func(current *TaskStatus) {
			current.Log = truncateLog(logBuf.String(), maxBuildLogBytes)
		})
	}

	imageRef := buildImageRef(req)
	appendLog(fmt.Sprintf("[worker] starting build task=%s image=%s", req.TaskID, imageRef))
	appendLog("[worker] build platform=linux/amd64")

	workDir, err := os.MkdirTemp("", "rayflow-build-")
	if err != nil {
		fail(task, &logBuf, "failed to create temp dir: "+err.Error())
		return
	}
	defer os.RemoveAll(workDir)

	jobType := strings.ToUpper(strings.TrimSpace(req.JobType))
	if jobType == "" {
		jobType = "SQL"
	}
	dependencies := make([]DependencyJar, 0, len(req.DependencyJars))
	for _, dependency := range req.DependencyJars {
		safeName := safeJarName(dependency.FileName)
		dependency.FileName = safeName
		dependency.LoadTarget = normalizeLoadTarget(dependency.LoadTarget)
		if dependency.LoadTarget == "PLUGIN" {
			dependency.PluginDirectory = safeDirectoryName(dependency.PluginDirectory)
			if dependency.PluginDirectory == "" {
				fail(task, &logBuf, "plugin dependency is missing pluginDirectory: "+safeName)
				return
			}
		}
		if err := downloadJar(dependency.DownloadURL, filepath.Join(workDir, safeName), dependency.Checksum); err != nil {
			fail(task, &logBuf, "failed to download dependency jar "+safeName+": "+err.Error())
			return
		}
		dependencies = append(dependencies, dependency)
	}

	if jobType == "JAR" {
		if err := downloadJar(req.MainJarDownloadURL, filepath.Join(workDir, "job.jar"), req.MainJarChecksum); err != nil {
			fail(task, &logBuf, "failed to download job jar: "+err.Error())
			return
		}
	} else {
		if err := writeBase64File(filepath.Join(workDir, "rayflow-flink-sql-runner.jar"), req.RunnerJarBase64); err != nil {
			fail(task, &logBuf, "failed to write runner jar: "+err.Error())
			return
		}
		if err := os.WriteFile(filepath.Join(workDir, "job.sql"), []byte(req.SQLContent), 0644); err != nil {
			fail(task, &logBuf, "failed to write job.sql: "+err.Error())
			return
		}
	}

	// ── Write Dockerfile ──────────────────────────────────────────────────
	flinkBase := req.FlinkBaseImage
	if flinkBase == "" {
		flinkBase = "flink:2.2.1"
	}
	dockerfile := buildDockerfile(flinkBase, jobType, dependencies, req.JobID, buildIDToken(req.TaskID))
	if err := os.WriteFile(filepath.Join(workDir, "Dockerfile"), []byte(dockerfile), 0644); err != nil {
		fail(task, &logBuf, "failed to write Dockerfile: "+err.Error())
		return
	}
	appendLog("[worker] build jobType=" + jobType)

	// ── Write credentials to ~/.docker/config.json (no docker login needed)
	// BuildKit reads auth directly from config.json, no daemon involvement.
	// This also works for insecure HTTP registries.
	if req.Username != "" && req.Password != "" {
		appendLog("[worker] writing registry credentials to ~/.docker/config.json")
		if err := writeDockerAuth(req.RegistryAuthority, req.Username, req.Password); err != nil {
			fail(task, &logBuf, "failed to write docker auth: "+err.Error())
			return
		}
	}

	// ── Buildx builder ────────────────────────────────────────────────────
	// Insecure registries need a dedicated persistent builder because the
	// registry transport is part of buildkitd configuration.
	buildkitConfig := parseImageRefConfig(req.BuildkitImage)
	if buildkitConfig.Ref == "" {
		buildkitConfig = parseImageRefConfig(os.Getenv("WORKER_BUILDKIT_IMAGE"))
	}
	buildkitImage := buildkitConfig.Ref
	if buildkitConfig.Insecure && buildkitConfig.Registry != "" {
		appendLog("[worker] BuildKit image registry uses HTTP/insecure: " + buildkitConfig.Registry)
		if err := ensureDockerdInsecureRegistry(workDir, buildkitConfig.Registry, appendLog); err != nil {
			fail(task, &logBuf, "failed to configure Docker daemon insecure registry for BuildKit image: "+err.Error())
			return
		}
	}
	builderName := "rayflow-worker-builder"

	if req.InsecureRegistry {
		if !validRegistryAuthority(req.RegistryAuthority) {
			fail(task, &logBuf, "invalid registry authority")
			return
		}
		if err := ensureDockerdInsecureRegistry(workDir, req.RegistryAuthority, appendLog); err != nil {
			fail(task, &logBuf, "failed to configure Docker daemon insecure registry: "+err.Error())
			return
		}
		// Write buildkitd.toml for this insecure registry
		toml := fmt.Sprintf(`[registry."%s"]
  http = true
  insecure = true
`, req.RegistryAuthority)
		tomlPath := filepath.Join(workDir, "buildkitd.toml")
		if err := os.WriteFile(tomlPath, []byte(toml), 0644); err != nil {
			fail(task, &logBuf, "failed to write buildkitd.toml: "+err.Error())
			return
		}

		registryHash := sha256.Sum256([]byte(req.RegistryAuthority + "\x00" + req.BuildProxy + "\x00" + buildkitImage))
		builderName = "rayflow-insecure-" + hex.EncodeToString(registryHash[:6])

		createArgs := []string{
			"buildx", "create",
			"--name", builderName,
			"--driver", "docker-container",
			"--config", tomlPath,
		}
		if buildkitImage != "" {
			createArgs = append(createArgs, "--driver-opt", "image="+buildkitImage)
		}
		if req.BuildProxy != "" {
			createArgs = append(createArgs,
				"--driver-opt", "env.http_proxy="+req.BuildProxy,
				"--driver-opt", "env.https_proxy="+req.BuildProxy,
				"--driver-opt", "env.no_proxy="+req.RegistryAuthority,
			)
		}
		if _, err := runCmd(workDir, "docker", "buildx", "inspect", builderName); err != nil {
			appendLog("[worker] creating persistent insecure-registry builder: " + builderName)
			out, createErr := runCmd(workDir, append([]string{"docker"}, createArgs...)...)
			appendLog(out)
			if createErr != nil {
				fail(task, &logBuf, "failed to create insecure-registry builder: "+createErr.Error())
				return
			}
		}
	} else if buildkitImage != "" {
		builderHash := sha256.Sum256([]byte(buildkitImage))
		builderName = "rayflow-worker-" + hex.EncodeToString(builderHash[:6])
		createArgs := []string{
			"buildx", "create",
			"--name", builderName,
			"--driver", "docker-container",
			"--driver-opt", "image=" + buildkitImage,
		}
		if req.BuildProxy != "" {
			createArgs = append(createArgs,
				"--driver-opt", "env.http_proxy="+req.BuildProxy,
				"--driver-opt", "env.https_proxy="+req.BuildProxy,
			)
		}
		if _, err := runCmd(workDir, "docker", "buildx", "inspect", builderName); err != nil {
			appendLog("[worker] creating persistent buildx builder: " + builderName)
			out, createErr := runCmd(workDir, append([]string{"docker"}, createArgs...)...)
			appendLog(out)
			if createErr != nil {
				fail(task, &logBuf, "failed to create buildx builder: "+createErr.Error())
				return
			}
		}
	}

	defer pruneBuilderCache(workDir, builderName)

	// ── docker buildx build --push ────────────────────────────────────────
	metadataFile := filepath.Join(workDir, "metadata.json")
	buildArgs := []string{
		"buildx", "build",
		"--builder", builderName,
		"--platform", "linux/amd64",
		"--push",
		"--metadata-file", metadataFile,
		"--build-arg", "FLINK_BASE_IMAGE=" + flinkBase,
		"-t", imageRef,
		".",
	}
	appendLog("[worker] running docker buildx build --push (builder=" + builderName + ")")
	out, err := runCmd(workDir, append([]string{"docker"}, buildArgs...)...)
	appendLog(out)
	if err != nil {
		fail(task, &logBuf, "docker buildx build failed: "+err.Error())
		return
	}

	digest := extractDigest(metadataFile)
	if digest != "" {
		appendLog("[worker] image digest: " + digest)
	}
	appendLog("[worker] build completed successfully")
	updateTask(task, func(current *TaskStatus) {
		current.Status = "SUCCEEDED"
		current.ImageURI = publishedImageURI(imageRef, digest, req.JobID)
		current.ImageDigest = digest
		current.FinishedAt = time.Now().UTC().Format(time.RFC3339)
		current.Log = truncateLog(logBuf.String(), maxBuildLogBytes)
	})
	log.Printf("[worker] task %s SUCCEEDED image=%s digest=%s", req.TaskID, imageRef, digest)
}

func publishedImageURI(imageRef, digest string, jobID int64) string {
	// An older backend does not send jobId and does not pin imageDigest when it
	// submits the FlinkDeployment. Return a digest-qualified image URI for that
	// compatibility path so either rolling-upgrade order remains cache-safe.
	if jobID <= 0 && digest != "" && !strings.Contains(imageRef, "@") {
		return imageRef + "@" + digest
	}
	return imageRef
}

// ──────────────────────────────────────────────
// Docker credentials helper
// ──────────────────────────────────────────────

// writeDockerAuth writes registry credentials directly to ~/.docker/config.json.
// BuildKit reads auth from this file without going through the docker daemon,
// so this works even for insecure (HTTP) registries.
func writeDockerAuth(registry, username, password string) error {
	dockerAuthMu.Lock()
	defer dockerAuthMu.Unlock()
	auth := base64.StdEncoding.EncodeToString([]byte(username + ":" + password))

	homeDir, err := os.UserHomeDir()
	if err != nil {
		homeDir = "/root"
	}
	configDir := filepath.Join(homeDir, ".docker")
	if err := os.MkdirAll(configDir, 0700); err != nil {
		return err
	}

	configPath := filepath.Join(configDir, "config.json")
	config := map[string]interface{}{}
	if data, err := os.ReadFile(configPath); err == nil {
		_ = json.Unmarshal(data, &config)
	}

	auths, _ := config["auths"].(map[string]interface{})
	if auths == nil {
		auths = map[string]interface{}{}
	}
	auths[registry] = map[string]interface{}{"auth": auth}
	config["auths"] = auths

	data, err := json.MarshalIndent(config, "", "  ")
	if err != nil {
		return err
	}
	tempPath := configPath + ".tmp"
	if err := os.WriteFile(tempPath, data, 0600); err != nil {
		return err
	}
	return os.Rename(tempPath, configPath)
}

// ──────────────────────────────────────────────
// Helpers
// ──────────────────────────────────────────────

func buildImageRef(req BuildRequest) string {
	ns := ""
	if req.NamespaceName != "" {
		ns = req.NamespaceName + "/"
	}
	if req.JobID > 0 {
		// Repository identity follows the immutable RayFlow job ID instead of the
		// mutable display name. Every build (including retries) gets a unique tag,
		// so IfNotPresent can never resolve a newly published version to stale node
		// cache content.
		return fmt.Sprintf("%s/%sflink-job-%d:v%d-b-%s",
			req.RegistryAuthority, ns, req.JobID, req.VersionNo, buildIDToken(req.TaskID))
	}
	// Requests from an older backend do not contain jobId. Keep the historical
	// job-name repository, but still use an immutable per-build tag.
	return fmt.Sprintf("%s/%s%s:v%d-b-%s",
		req.RegistryAuthority, ns, slugify(req.JobName), req.VersionNo, buildIDToken(req.TaskID))
}

func buildIDToken(taskID string) string {
	normalized := strings.ToLower(taskID)
	if len(normalized) == 36 && normalized[8] == '-' && normalized[13] == '-' &&
		normalized[18] == '-' && normalized[23] == '-' {
		compact := strings.ReplaceAll(normalized, "-", "")
		if decoded, err := hex.DecodeString(compact); err == nil && len(decoded) == 16 {
			return compact
		}
	}
	digest := sha256.Sum256([]byte(taskID))
	return hex.EncodeToString(digest[:16])
}

func buildDockerfile(flinkBase, jobType string, dependencies []DependencyJar, jobID int64, buildID string) string {
	var b strings.Builder
	b.WriteString(fmt.Sprintf(`ARG FLINK_BASE_IMAGE=%s
FROM ${FLINK_BASE_IMAGE}
USER root
RUN mkdir -p /opt/flink/usrlib /opt/rayflow/jobs
RUN set -eu; \
    plugin_count="$(find /opt/flink/opt -maxdepth 1 -type f -name 'flink-s3-fs-hadoop-*.jar' | wc -l | tr -d ' ')"; \
    if [ "$plugin_count" -ne 1 ]; then echo "Expected exactly one Flink S3 Hadoop plugin; found $plugin_count" >&2; exit 1; fi; \
    mkdir -p /opt/flink/plugins/s3-fs-hadoop; \
    ln -s /opt/flink/opt/flink-s3-fs-hadoop-*.jar /opt/flink/plugins/s3-fs-hadoop/
`, flinkBase))
	if jobID > 0 {
		b.WriteString(fmt.Sprintf("LABEL com.rayflow.job.id=\"%d\" com.rayflow.build.id=\"%s\"\n", jobID, buildID))
	}
	for _, dependency := range dependencies {
		switch dependency.LoadTarget {
		case "FLINK_LIB":
			b.WriteString(fmt.Sprintf("COPY %s /opt/flink/lib/%s\n", dependency.FileName, dependency.FileName))
		case "PLUGIN":
			b.WriteString(fmt.Sprintf("RUN mkdir -p /opt/flink/plugins/%s\n", dependency.PluginDirectory))
			b.WriteString(fmt.Sprintf("COPY %s /opt/flink/plugins/%s/%s\n", dependency.FileName, dependency.PluginDirectory, dependency.FileName))
		default:
			b.WriteString(fmt.Sprintf("COPY %s /opt/flink/usrlib/%s\n", dependency.FileName, dependency.FileName))
		}
	}
	if jobType == "JAR" {
		b.WriteString("COPY job.jar /opt/flink/usrlib/job.jar\n")
		b.WriteString(`LABEL org.opencontainers.image.vendor="RayFlow"
LABEL com.rayflow.job.type="flink-jar"
`)
		return b.String()
	}
	b.WriteString(`COPY rayflow-flink-sql-runner.jar /opt/flink/usrlib/rayflow-flink-sql-runner.jar
COPY job.sql /opt/rayflow/jobs/job.sql
LABEL org.opencontainers.image.vendor="RayFlow"
LABEL com.rayflow.job.type="flink-sql"
`)
	return b.String()
}

func normalizeLoadTarget(value string) string {
	switch strings.ToUpper(strings.TrimSpace(value)) {
	case "FLINK_LIB":
		return "FLINK_LIB"
	case "PLUGIN":
		return "PLUGIN"
	default:
		return "USER_LIB"
	}
}

func safeDirectoryName(value string) string {
	value = strings.TrimSpace(value)
	if value == "" || filepath.Base(value) != value {
		return ""
	}
	for _, r := range value {
		if (r >= 'a' && r <= 'z') || (r >= 'A' && r <= 'Z') || (r >= '0' && r <= '9') || r == '.' || r == '_' || r == '-' {
			continue
		}
		return ""
	}
	return value
}

func writeBase64File(path, encoded string) error {
	bytes, err := base64.StdEncoding.DecodeString(encoded)
	if err != nil {
		return err
	}
	return os.WriteFile(path, bytes, 0644)
}

func downloadJar(downloadURL, path, expectedChecksum string) error {
	if !strings.HasPrefix(downloadURL, "http://") && !strings.HasPrefix(downloadURL, "https://") {
		return fmt.Errorf("download URL must use http or https")
	}
	client := &http.Client{Timeout: 30 * time.Minute}
	response, err := client.Get(downloadURL)
	if err != nil {
		return err
	}
	defer response.Body.Close()
	if response.StatusCode < 200 || response.StatusCode >= 300 {
		return fmt.Errorf("download returned HTTP %d", response.StatusCode)
	}
	if response.ContentLength > maxJarBytes {
		return fmt.Errorf("JAR exceeds 256 MiB")
	}
	file, err := os.OpenFile(path, os.O_CREATE|os.O_TRUNC|os.O_WRONLY, 0644)
	if err != nil {
		return err
	}
	hash := sha256.New()
	written, copyErr := io.Copy(io.MultiWriter(file, hash), io.LimitReader(response.Body, maxJarBytes+1))
	closeErr := file.Close()
	if copyErr != nil {
		_ = os.Remove(path)
		return copyErr
	}
	if closeErr != nil {
		_ = os.Remove(path)
		return closeErr
	}
	if written > maxJarBytes {
		_ = os.Remove(path)
		return fmt.Errorf("JAR exceeds 256 MiB")
	}
	actual := hex.EncodeToString(hash.Sum(nil))
	expected := strings.TrimPrefix(strings.ToLower(strings.TrimSpace(expectedChecksum)), "sha256:")
	if expected != "" && actual != expected {
		_ = os.Remove(path)
		return fmt.Errorf("SHA-256 checksum mismatch")
	}
	return nil
}

func validRegistryAuthority(value string) bool {
	if value == "" {
		return false
	}
	for _, r := range value {
		if (r >= 'a' && r <= 'z') || (r >= 'A' && r <= 'Z') || (r >= '0' && r <= '9') ||
			r == '.' || r == '-' || r == ':' || r == '[' || r == ']' {
			continue
		}
		return false
	}
	return true
}

func ensureDockerdInsecureRegistry(workDir, registry string, appendLog func(string)) error {
	if !validRegistryAuthority(registry) {
		return fmt.Errorf("invalid registry authority: %s", registry)
	}
	dockerdMu.Lock()
	defer dockerdMu.Unlock()

	configured, err := dockerDaemonHasInsecureRegistry(workDir, registry)
	if err == nil && configured {
		return nil
	}

	appendLog("[worker] configuring Docker daemon insecure registry: " + registry)
	if err := restartDockerdWithInsecureRegistry(workDir, registry); err != nil {
		return err
	}
	configured, err = dockerDaemonHasInsecureRegistry(workDir, registry)
	if err != nil {
		return err
	}
	if !configured {
		return fmt.Errorf("Docker daemon restarted but registry is not listed as insecure: %s", registry)
	}
	appendLog("[worker] Docker daemon accepts insecure registry: " + registry)
	return nil
}

func dockerDaemonHasInsecureRegistry(workDir, registry string) (bool, error) {
	out, err := runCmd(workDir, "docker", "info")
	if err != nil {
		return false, err
	}
	return strings.Contains(out, registry), nil
}

func restartDockerdWithInsecureRegistry(workDir, registry string) error {
	if err := stopDockerd(workDir); err != nil {
		return err
	}

	logPath := filepath.Join(os.TempDir(), "rayflow-worker-dockerd.log")
	logFile, err := os.OpenFile(logPath, os.O_CREATE|os.O_WRONLY|os.O_APPEND, 0600)
	if err != nil {
		return fmt.Errorf("open dockerd log: %w", err)
	}
	cmd := exec.Command(
		"dockerd-entrypoint.sh",
		"dockerd",
		"--host=unix:///var/run/docker.sock",
		"--insecure-registry="+registry,
	)
	cmd.Stdout = logFile
	cmd.Stderr = logFile
	cmd.Env = append(os.Environ(), "DOCKER_TLS_CERTDIR=")
	if err := cmd.Start(); err != nil {
		_ = logFile.Close()
		return fmt.Errorf("start dockerd: %w", err)
	}
	go func() {
		_ = cmd.Wait()
		_ = logFile.Close()
	}()

	var lastErr error
	for i := 0; i < 60; i++ {
		if _, err := runCmd(workDir, "docker", "info"); err == nil {
			return nil
		} else {
			lastErr = err
		}
		time.Sleep(time.Second)
	}
	return fmt.Errorf("dockerd did not become ready: %v; dockerd log: %s", lastErr, tailFile(logPath, 4096))
}

func stopDockerd(workDir string) error {
	_, _ = runCmd(workDir, "sh", "-lc", "pids=$(pidof dockerd 2>/dev/null || true); if [ -n \"$pids\" ]; then kill $pids; fi")
	for i := 0; i < 40; i++ {
		if _, err := runCmd(workDir, "sh", "-lc", "pidof dockerd >/dev/null 2>&1"); err != nil {
			_, _ = runCmd(workDir, "sh", "-lc", "rm -f /var/run/docker.pid /var/run/docker.sock")
			return nil
		}
		time.Sleep(500 * time.Millisecond)
	}
	_, _ = runCmd(workDir, "sh", "-lc", "pids=$(pidof dockerd 2>/dev/null || true); if [ -n \"$pids\" ]; then kill -9 $pids; fi")
	for i := 0; i < 20; i++ {
		if _, err := runCmd(workDir, "sh", "-lc", "pidof dockerd >/dev/null 2>&1"); err != nil {
			_, _ = runCmd(workDir, "sh", "-lc", "rm -f /var/run/docker.pid /var/run/docker.sock")
			return nil
		}
		time.Sleep(500 * time.Millisecond)
	}
	return fmt.Errorf("dockerd did not stop")
}

func tailFile(path string, maxBytes int64) string {
	data, err := os.ReadFile(path)
	if err != nil {
		return ""
	}
	if int64(len(data)) > maxBytes {
		data = data[int64(len(data))-maxBytes:]
	}
	return strings.TrimSpace(sanitizeLog(string(data)))
}

func pruneBuilderCache(workDir, builderName string) {
	maxUsedSpace := strings.TrimSpace(os.Getenv("WORKER_BUILDKIT_MAX_USED_SPACE"))
	if maxUsedSpace == "" {
		maxUsedSpace = "20gb"
	}
	out, err := runCmd(workDir, "docker", "buildx", "prune", "--builder", builderName,
		"--force", "--max-used-space", maxUsedSpace)
	if err != nil {
		log.Printf("[worker] build cache prune failed for %s: %v", builderName, err)
	} else if strings.TrimSpace(out) != "" {
		log.Printf("[worker] build cache pruned for %s: %s", builderName, strings.TrimSpace(out))
	}
}

func safeJarName(name string) string {
	base := filepath.Base(name)
	base = strings.Map(func(r rune) rune {
		if (r >= 'a' && r <= 'z') || (r >= 'A' && r <= 'Z') || (r >= '0' && r <= '9') || r == '.' || r == '_' || r == '-' {
			return r
		}
		return '-'
	}, base)
	if !strings.HasSuffix(strings.ToLower(base), ".jar") {
		base += ".jar"
	}
	if base == ".jar" {
		return "dependency.jar"
	}
	return base
}

func slugify(name string) string {
	var sb strings.Builder
	for _, ch := range strings.ToLower(name) {
		if (ch >= 'a' && ch <= 'z') || (ch >= '0' && ch <= '9') || ch == '.' || ch == '_' || ch == '-' {
			sb.WriteRune(ch)
		} else {
			sb.WriteRune('-')
		}
	}
	s := strings.Trim(sb.String(), "-")
	if s == "" {
		return "job"
	}
	return s
}

func fail(task *TaskStatus, logBuf *strings.Builder, msg string) {
	logBuf.WriteString("[worker] ERROR: " + msg + "\n")
	updateTask(task, func(current *TaskStatus) {
		current.Status = "FAILED"
		current.FinishedAt = time.Now().UTC().Format(time.RFC3339)
		current.Log = truncateLog(logBuf.String(), maxBuildLogBytes)
	})
	log.Printf("[worker] task %s FAILED: %s", task.TaskID, msg)
}

func runCmd(workDir string, command ...string) (string, error) {
	cmd := exec.Command(command[0], command[1:]...)
	cmd.Dir = workDir
	out, err := cmd.CombinedOutput()
	output := string(out)
	if err != nil {
		return output, fmt.Errorf("exit %v: %s", err, output)
	}
	return output, nil
}

func extractDigest(metadataFile string) string {
	data, err := os.ReadFile(metadataFile)
	if err != nil {
		return ""
	}
	var metadata map[string]json.RawMessage
	if err := json.Unmarshal(data, &metadata); err != nil {
		return ""
	}
	value, ok := metadata["containerimage.digest"]
	if !ok {
		return ""
	}
	var digest string
	if err := json.Unmarshal(value, &digest); err != nil {
		return ""
	}
	return canonicalImageDigest(digest)
}

func canonicalImageDigest(value string) string {
	digest := strings.TrimSpace(strings.ToLower(value))
	const prefix = "sha256:"
	if !strings.HasPrefix(digest, prefix) {
		return ""
	}
	decoded, err := hex.DecodeString(strings.TrimPrefix(digest, prefix))
	if err != nil || len(decoded) != sha256.Size {
		return ""
	}
	return digest
}

func truncateLog(s string, maxBytes int) string {
	s = sanitizeLog(s)
	if len(s) <= maxBytes {
		return s
	}
	return s[len(s)-maxBytes:]
}

func sanitizeLog(s string) string {
	return strings.Map(func(r rune) rune {
		if r == '\n' || r == '\r' || r == '\t' {
			return r
		}
		if r < 0x20 || r == 0x7f {
			return -1
		}
		return r
	}, s)
}

// ──────────────────────────────────────────────
// Main
// ──────────────────────────────────────────────

func main() {
	loadPersistedTasks()
	cleanupExpiredTasks(time.Now().UTC())
	go func() {
		ticker := time.NewTicker(time.Hour)
		defer ticker.Stop()
		for now := range ticker.C {
			cleanupExpiredTasks(now.UTC())
		}
	}()
	port := os.Getenv("WORKER_PORT")
	if port == "" {
		port = "8090"
	}
	mux := http.NewServeMux()
	mux.HandleFunc("/api/health", handleHealth)
	mux.HandleFunc("/api/build", handleBuild)
	mux.HandleFunc("/api/udf/build", handleUdfBuild)
	mux.HandleFunc("/api/tasks/", handleGetTask)
	log.Printf("rayflow-worker listening on :%s", port)
	if err := http.ListenAndServe(":"+port, mux); err != nil {
		log.Fatal(err)
	}
}
