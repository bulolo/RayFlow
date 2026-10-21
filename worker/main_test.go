package main

import (
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"fmt"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"strings"
	"testing"
	"time"
)

func TestDownloadJarStreamsAndVerifiesChecksum(t *testing.T) {
	content := []byte("valid jar bytes")
	digest := sha256.Sum256(content)
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		_, _ = w.Write(content)
	}))
	defer server.Close()

	target := filepath.Join(t.TempDir(), "dependency.jar")
	if err := downloadJar(server.URL, target, "sha256:"+hex.EncodeToString(digest[:])); err != nil {
		t.Fatal(err)
	}
	actual, err := os.ReadFile(target)
	if err != nil || string(actual) != string(content) {
		t.Fatalf("unexpected downloaded content: %q, err=%v", actual, err)
	}
}

func TestDownloadJarRejectsChecksumMismatchAndRemovesFile(t *testing.T) {
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		_, _ = w.Write([]byte("corrupted"))
	}))
	defer server.Close()

	target := filepath.Join(t.TempDir(), "dependency.jar")
	if err := downloadJar(server.URL, target, "sha256:0000"); err == nil {
		t.Fatal("expected checksum mismatch")
	}
	if _, err := os.Stat(target); !os.IsNotExist(err) {
		t.Fatalf("invalid download remained on disk: %v", err)
	}
}

func TestBuildDockerfilePlacesDependenciesByLoadTarget(t *testing.T) {
	dockerfile := buildDockerfile("flink:2.2.1", "JAR", []DependencyJar{
		{FileName: "paimon-flink.jar", LoadTarget: "FLINK_LIB"},
		{FileName: "action.jar", LoadTarget: "USER_LIB"},
		{FileName: "metrics.jar", LoadTarget: "PLUGIN", PluginDirectory: "metrics"},
	}, 0, "")

	for _, expected := range []string{
		"COPY paimon-flink.jar /opt/flink/lib/paimon-flink.jar",
		"COPY action.jar /opt/flink/usrlib/action.jar",
		"COPY metrics.jar /opt/flink/plugins/metrics/metrics.jar",
		"COPY job.jar /opt/flink/usrlib/job.jar",
	} {
		if !strings.Contains(dockerfile, expected) {
			t.Fatalf("Dockerfile missing %q:\n%s", expected, dockerfile)
		}
	}
	if strings.Contains(dockerfile, "flink-s3-fs-hadoop") {
		t.Fatalf("Dockerfile must not enable the S3 plugin; runtime Pod Template owns built-in plugin activation:\n%s", dockerfile)
	}
}

func TestBuildDockerfileIncludesSqlDependencies(t *testing.T) {
	dockerfile := buildDockerfile("flink:2.2.1", "SQL", []DependencyJar{
		{FileName: "paimon-flink.jar", LoadTarget: "FLINK_LIB"},
	}, 0, "")
	if !strings.Contains(dockerfile, "COPY paimon-flink.jar /opt/flink/lib/paimon-flink.jar") {
		t.Fatalf("SQL Dockerfile missing dependency:\n%s", dockerfile)
	}
}

func TestBuildDockerfileMakesNewBuildDigestUnique(t *testing.T) {
	dockerfile := buildDockerfile("flink:2.2.1", "SQL", nil, 91, "ac0c12209f0c42349bd3a98c5a0ae482")

	for _, expected := range []string{
		`com.rayflow.job.id="91"`,
		`com.rayflow.build.id="ac0c12209f0c42349bd3a98c5a0ae482"`,
	} {
		if !strings.Contains(dockerfile, expected) {
			t.Fatalf("Dockerfile missing immutable build label %q:\n%s", expected, dockerfile)
		}
	}
}

func TestTaskStatePersistsUpdates(t *testing.T) {
	t.Setenv("WORKER_STATE_DIR", t.TempDir())
	task := &TaskStatus{TaskID: "task-1", Status: "PENDING"}
	storeTask(task)
	updateTask(task, func(current *TaskStatus) {
		current.Status = "SUCCEEDED"
		current.ImageURI = "registry.example/rayflow/job:v1"
	})

	payload, err := os.ReadFile(filepath.Join(taskStateDir(), "task-1.json"))
	if err != nil {
		t.Fatal(err)
	}
	var persisted TaskStatus
	if err := json.Unmarshal(payload, &persisted); err != nil {
		t.Fatal(err)
	}
	if persisted.Status != "SUCCEEDED" || persisted.ImageURI == "" {
		t.Fatalf("unexpected persisted task: %+v", persisted)
	}
}

func TestHandleGetTaskSnapshotsConcurrentUpdates(t *testing.T) {
	t.Setenv("WORKER_STATE_DIR", t.TempDir())
	task := &TaskStatus{TaskID: "concurrent-task", Status: "RUNNING"}
	storeTask(task)
	done := make(chan struct{})
	go func() {
		defer close(done)
		for i := 0; i < 100; i++ {
			updateTask(task, func(current *TaskStatus) {
				current.Log = fmt.Sprintf("log-%d", i)
			})
		}
	}()

	for i := 0; i < 100; i++ {
		request := httptest.NewRequest("GET", "/api/tasks/concurrent-task", nil)
		response := httptest.NewRecorder()
		handleGetTask(response, request)
		if response.Code != 200 {
			t.Fatalf("unexpected status: %d", response.Code)
		}
		var snapshot TaskStatus
		if err := json.Unmarshal(response.Body.Bytes(), &snapshot); err != nil {
			t.Fatal(err)
		}
	}
	<-done
}

func TestLoadPersistedTasksCreatesStateDirectory(t *testing.T) {
	stateDir := filepath.Join(t.TempDir(), "tasks")
	t.Setenv("WORKER_STATE_DIR", stateDir)

	loadPersistedTasks()

	info, err := os.Stat(stateDir)
	if err != nil {
		t.Fatal(err)
	}
	if !info.IsDir() {
		t.Fatalf("task state path is not a directory: %s", stateDir)
	}
}

func TestTaskIDValidationRejectsPathTraversal(t *testing.T) {
	if !validTaskID("550e8400-e29b-41d4-a716-446655440000") {
		t.Fatal("expected UUID task ID to be valid")
	}
	for _, value := range []string{"../../escape", "task/child", "task id", ""} {
		if validTaskID(value) {
			t.Fatalf("expected task ID to be rejected: %q", value)
		}
	}
}

func TestCleanupExpiredTasksRemovesMemoryAndDiskState(t *testing.T) {
	t.Setenv("WORKER_STATE_DIR", t.TempDir())
	t.Setenv("WORKER_TASK_RETENTION_HOURS", "1")
	task := &TaskStatus{
		TaskID:     "expired-task",
		Status:     "SUCCEEDED",
		FinishedAt: time.Now().UTC().Add(-2 * time.Hour).Format(time.RFC3339),
	}
	storeTask(task)

	cleanupExpiredTasks(time.Now().UTC())

	if _, ok := loadTask(task.TaskID); ok {
		t.Fatal("expired task remained in memory")
	}
	if _, err := os.Stat(filepath.Join(taskStateDir(), task.TaskID+".json")); !os.IsNotExist(err) {
		t.Fatalf("expired task state remained on disk: %v", err)
	}
}

func TestTruncateLogKeepsTailAndBuildCompletion(t *testing.T) {
	prefix := "[worker] very old log line\n" + strings.Repeat("x", maxBuildLogBytes+1024)
	log := truncateLog(prefix+"\n[worker] build completed successfully\n", maxBuildLogBytes)

	if len(log) > maxBuildLogBytes {
		t.Fatalf("log exceeded limit: %d", len(log))
	}
	if !strings.Contains(log, "[worker] build completed successfully") {
		t.Fatalf("truncated log lost completion marker")
	}
	if strings.Contains(log, "[worker] very old log line") {
		t.Fatalf("expected head of oversized log to be trimmed")
	}
}

func TestBuildkitImageRegistryDoesNotDecideTargetRegistrySecurity(t *testing.T) {
	for _, buildkitImage := range []string{
		"ccr.ccs.tencentyun.com/rayflow/buildkit:buildx-stable-1",
		"registry.cn-hangzhou.aliyuncs.com/rayflow/buildkit:buildx-stable-1",
	} {
		buildkitConfig := parseImageRefConfig(buildkitImage)
		req := BuildRequest{
			RegistryAuthority: "192.168.103.162:8088",
			InsecureRegistry:  true,
			BuildkitImage:     buildkitImage,
		}
		if req.RegistryAuthority == buildkitConfig.Registry {
			t.Fatalf("target registry should not be inferred from buildkit image: %s", buildkitImage)
		}
		if buildkitConfig.Insecure {
			t.Fatalf("public cloud buildkit image should not be insecure by default: %s", buildkitImage)
		}
	}
}

func TestBuildkitImageSupportsExplicitHttpRegistry(t *testing.T) {
	config := parseImageRefConfig("http://192.168.103.162:8088/rayflow/buildkit:buildx-stable-1")

	if config.Ref != "192.168.103.162:8088/rayflow/buildkit:buildx-stable-1" {
		t.Fatalf("unexpected normalized buildkit image: %s", config.Ref)
	}
	if config.Registry != "192.168.103.162:8088" {
		t.Fatalf("unexpected buildkit registry: %s", config.Registry)
	}
	if !config.Insecure {
		t.Fatal("expected explicit http buildkit image registry to be insecure")
	}
}

func TestBuildkitImageSupportsExplicitHttpsRegistry(t *testing.T) {
	config := parseImageRefConfig("https://registry.cn-hangzhou.aliyuncs.com/rayflow/buildkit:buildx-stable-1")

	if config.Ref != "registry.cn-hangzhou.aliyuncs.com/rayflow/buildkit:buildx-stable-1" {
		t.Fatalf("unexpected normalized buildkit image: %s", config.Ref)
	}
	if config.Registry != "registry.cn-hangzhou.aliyuncs.com" {
		t.Fatalf("unexpected buildkit registry: %s", config.Registry)
	}
	if config.Insecure {
		t.Fatal("expected explicit https buildkit image registry to be secure")
	}
}

func TestBuildImageRefUsesStableJobIDAndUniqueBuildTag(t *testing.T) {
	req := BuildRequest{
		TaskID:            "ac0c1220-9f0c-4234-9bd3-a98c5a0ae482",
		RegistryAuthority: "192.168.103.162:8088",
		NamespaceName:     "rayflow-prod",
		JobID:             91,
		JobName:           "renamed-job",
		VersionNo:         1,
	}

	got := buildImageRef(req)
	want := "192.168.103.162:8088/rayflow-prod/flink-job-91:v1-b-ac0c12209f0c42349bd3a98c5a0ae482"
	if got != want {
		t.Fatalf("unexpected image ref: got %q want %q", got, want)
	}

	req.JobName = "renamed-again"
	if renamed := buildImageRef(req); renamed != want {
		t.Fatalf("job rename changed stable image ref: got %q want %q", renamed, want)
	}

	req.TaskID = "e8320762-6615-4954-a852-1b72b09673be"
	if retried := buildImageRef(req); retried == want {
		t.Fatalf("retry reused an existing image tag: %q", retried)
	}
}

func TestBuildImageRefKeepsLegacyRepositoryButUsesUniqueTagForRollingUpgrade(t *testing.T) {
	req := BuildRequest{
		TaskID:            "ac0c1220-9f0c-4234-9bd3-a98c5a0ae482",
		RegistryAuthority: "registry.example.com",
		NamespaceName:     "rayflow",
		JobName:           "Orders SQL",
		VersionNo:         3,
	}

	if got, want := buildImageRef(req), "registry.example.com/rayflow/orders-sql:v3-b-ac0c12209f0c42349bd3a98c5a0ae482"; got != want {
		t.Fatalf("unexpected legacy image ref: got %q want %q", got, want)
	}
}

func TestBuildIDTokenDoesNotCollapsePunctuationVariants(t *testing.T) {
	left := buildIDToken("build-a")
	right := buildIDToken("build_a")
	if left == right {
		t.Fatalf("distinct task IDs produced the same build token: %q", left)
	}
	if len(left) != 32 || len(right) != 32 {
		t.Fatalf("fallback build tokens must be 32 hex characters: %q %q", left, right)
	}
}

func TestBuildIDTokenDoesNotTruncateDistinctLongTaskIDs(t *testing.T) {
	prefix := strings.Repeat("a", 32)
	left := buildIDToken(prefix + "-left")
	right := buildIDToken(prefix + "-right")
	if left == right {
		t.Fatalf("distinct long task IDs produced the same build token: %q", left)
	}
}

func TestExtractDigestReturnsCanonicalDigestFromBuildkitMetadata(t *testing.T) {
	metadataFile := filepath.Join(t.TempDir(), "metadata.json")
	metadata := []byte(`{
  "containerimage.config.digest": "sha256:config",
  "containerimage.digest": "sha256:abcdefabcdefabcdefabcdefabcdefabcdefabcdefabcdefabcdefabcdefabcd"
}`)
	if err := os.WriteFile(metadataFile, metadata, 0600); err != nil {
		t.Fatal(err)
	}

	got := extractDigest(metadataFile)
	want := "sha256:abcdefabcdefabcdefabcdefabcdefabcdefabcdefabcdefabcdefabcdefabcd"
	if got != want {
		t.Fatalf("unexpected image digest: got %q want %q", got, want)
	}
}

func TestExtractDigestRejectsMalformedBuildkitDigest(t *testing.T) {
	metadataFile := filepath.Join(t.TempDir(), "metadata.json")
	if err := os.WriteFile(metadataFile, []byte(`{"containerimage.digest":"sha256:not-a-digest"}`), 0600); err != nil {
		t.Fatal(err)
	}
	if got := extractDigest(metadataFile); got != "" {
		t.Fatalf("malformed digest was accepted: %q", got)
	}
}

func TestPublishedImageURIProtectsLegacyBackendDuringRollingUpgrade(t *testing.T) {
	imageRef := "registry.example.com/rayflow/orders:v1"
	digest := "sha256:abcdefabcdefabcdefabcdefabcdefabcdefabcdefabcdefabcdefabcdefabcd"

	if got, want := publishedImageURI(imageRef, digest, 0), imageRef+"@"+digest; got != want {
		t.Fatalf("legacy request was not digest-pinned: got %q want %q", got, want)
	}
	if got := publishedImageURI(imageRef, digest, 91); got != imageRef {
		t.Fatalf("new request should preserve its readable unique tag: %q", got)
	}
}
