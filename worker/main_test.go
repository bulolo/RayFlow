package main

import (
	"encoding/json"
	"fmt"
	"net/http/httptest"
	"os"
	"path/filepath"
	"testing"
	"time"
)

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
