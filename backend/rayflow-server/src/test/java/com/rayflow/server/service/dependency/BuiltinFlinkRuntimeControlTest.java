package com.rayflow.server.service.dependency;

import com.fasterxml.jackson.databind.ObjectMapper;
import org.junit.jupiter.api.Test;

import java.util.ArrayDeque;
import java.util.ArrayList;
import java.util.List;

import static org.junit.jupiter.api.Assertions.*;

class BuiltinFlinkRuntimeControlTest {
    private static final String ID = "a".repeat(64);
    private static final String HASH = "b".repeat(64);
    private static final String INSPECT = "\"" + ID + "\" {\"com.docker.compose.service\":\"flink\"} [\"bash\",\"/opt/flink/bin/rayflow-standalone.sh\"] true";

    private static class FakeControl extends BuiltinFlinkRuntimeControl {
        final ArrayDeque<CommandResult> results = new ArrayDeque<>();
        final List<List<String>> commands = new ArrayList<>();
        boolean interruptWait;

        FakeControl() { super("docker", "rayflow_flink", "default", "app=flink", 1, new ObjectMapper()); }
        FakeControl reply(int code, String output) { results.add(new CommandResult(code, output)); return this; }
        @Override CommandResult command(List<String> command, int timeout) {
            commands.add(command);
            return results.removeFirst();
        }
        @Override void pause() throws InterruptedException {
            if (interruptWait) throw new InterruptedException("shutdown");
            Thread.sleep(1100);
        }
    }

    @Test
    void onlySucceedsAfterHealthAndExactManifestMatchAndPinsContainerId() throws Exception {
        var control = new FakeControl().reply(0, INSPECT).reply(0, "flink-2.2.x\n2.2.1").reply(0, ID).reply(0, HASH + "\n");
        var progress = new ArrayList<String>();
        String result = control.restart("flink-2.2.x", HASH, "2.2.1", progress::add);
        assertTrue(result.contains("已就绪"));
        assertTrue(result.contains("Flink 2.2.x 当前发布的共享依赖"));
        assertTrue(result.contains("运行作业的恢复状态请另行检查"));
        assertEquals(List.of("docker", "restart", ID), control.commands.get(2));
        assertEquals(ID, control.commands.get(1).get(2));
        assertEquals(ID, control.commands.get(3).get(2));
        assertTrue(progress.stream().anyMatch(s -> s.contains("等待")));
    }

    @Test
    void refusesLegacyContainerBeforeRestart() {
        var control = new FakeControl().reply(0, INSPECT).reply(1, "");
        var error = assertThrows(IllegalStateException.class, () -> control.restart("flink-2.2.x", HASH, "2.2.1", ignored -> {}));
        assertTrue(error.getMessage().contains("升级/重建"));
        assertEquals(2, control.commands.size());
    }

    @Test
    void refusesDifferentProfileBeforeRestart() {
        var control = new FakeControl().reply(0, INSPECT).reply(0, "flink-2.3.x\n2.3.0");
        assertTrue(assertThrows(IllegalStateException.class, () -> control.restart("flink-2.2.x", HASH, "2.2.1", ignored -> {})).getMessage().contains("版本线"));
        assertEquals(2, control.commands.size());
    }

    @Test
    void refusesWrongServiceOrStartupCommandOrStoppedContainer() {
        for (String inspect : List.of(INSPECT.replace("\"flink\"", "\"backend\""),
                INSPECT.replace("rayflow-standalone.sh", "other.sh"), INSPECT.replace(" true", " false"))) {
            var control = new FakeControl().reply(0, inspect);
            assertThrows(IllegalStateException.class, () -> control.restart("flink-2.2.x", HASH, "2.2.1", ignored -> {}));
            assertEquals(1, control.commands.size());
        }
    }

    @Test
    void doesNotExposeCommandOutputOnFailure() {
        var control = new FakeControl().reply(1, "sensitive-output");
        var error = assertThrows(IllegalStateException.class, () -> control.restart("flink-2.2.x", HASH, "2.2.1", ignored -> {}));
        assertFalse(error.getMessage().contains("sensitive-output"));
    }

    @Test
    void successfulRestartCommandAloneIsNotSuccess() {
        var control = new FakeControl().reply(0, INSPECT).reply(0, "flink-2.2.x\n2.2.1").reply(0, ID).reply(1, "");
        assertTrue(assertThrows(IllegalStateException.class, () -> control.restart("flink-2.2.x", HASH, "2.2.1", ignored -> {})).getMessage().contains("就绪检查超时"));
    }

    @Test
    void healthyRuntimeWithOldManifestIsNotSuccess() {
        var control = new FakeControl().reply(0, INSPECT).reply(0, "flink-2.2.x\n2.2.1").reply(0, ID).reply(0, "c".repeat(64));
        assertTrue(assertThrows(IllegalStateException.class, () -> control.restart("flink-2.2.x", HASH, "2.2.1", ignored -> {})).getMessage().contains("清单与本次目标不一致"));
    }

    @Test
    void interruptionStopsWaitingWithoutRepeatingRestart() {
        var control = new FakeControl().reply(0, INSPECT).reply(0, "flink-2.2.x\n2.2.1").reply(0, ID).reply(1, "");
        control.interruptWait = true;
        assertThrows(InterruptedException.class, () -> control.restart("flink-2.2.x", HASH, "2.2.1", ignored -> {}));
        assertEquals(1, control.commands.stream().filter(c -> c.get(1).equals("restart")).count());
    }

    @Test
    void validatesArgumentsBeforeAnyContainerOperation() {
        var control = new FakeControl();
        assertThrows(IllegalArgumentException.class, () -> control.restart("flink-2.2.x;echo bad", HASH, "2.2.1", ignored -> {}));
        assertThrows(IllegalArgumentException.class, () -> control.restart("flink-2.2.x", "invalid", "2.2.1", ignored -> {}));
        assertTrue(control.commands.isEmpty());
    }
    @Test
    void refusesImageBelowManifestMinimumBeforeRestart() {
        var control = new FakeControl().reply(0, INSPECT).reply(0, "flink-2.2.x\n2.2.1");
        assertTrue(assertThrows(IllegalStateException.class, () -> control.restart("flink-2.2.x", HASH, "2.2.2", ignored -> {})).getMessage().contains("低于"));
        assertEquals(2, control.commands.size());
    }
    @Test
    void failsImmediatelyWhenHealthyRuntimeHasNoInstalledS3Manifest() {
        var control = new FakeControl().reply(0, INSPECT).reply(0, "flink-2.2.x\n2.2.1")
                .reply(0, ID).reply(42, "RAYFLOW_RUNTIME_MANIFEST_MISSING");
        var error = assertThrows(IllegalStateException.class,
                () -> control.restart("flink-2.2.x", HASH, "2.2.1", ignored -> {}));
        assertTrue(error.getMessage().contains("没有安装 S3 启动清单"));
        assertEquals(1, control.commands.stream().filter(c -> c.get(1).equals("restart")).count());
    }
}
