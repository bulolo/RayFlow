package com.rayflow.server.service;

import com.baomidou.mybatisplus.core.conditions.Wrapper;
import com.baomidou.mybatisplus.core.MybatisConfiguration;
import com.baomidou.mybatisplus.core.metadata.TableInfoHelper;
import com.rayflow.server.config.properties.RayflowImagePublishProperties;
import com.rayflow.server.mapper.JobVersionMapper;
import com.rayflow.server.model.entity.JobVersion;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.BeforeAll;
import org.mockito.ArgumentCaptor;
import org.apache.ibatis.builder.MapperBuilderAssistant;

import java.time.Instant;
import java.time.LocalDateTime;
import java.util.List;

import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

class ImageBuildTaskPollerTest {

    @BeforeAll
    static void initializeMybatisMetadata() {
        TableInfoHelper.initTableInfo(
                new MapperBuilderAssistant(new MybatisConfiguration(), ""),
                JobVersion.class);
    }

    @Test
    void retryTimeoutUsesLatestBuildStartInsteadOfVersionCreation() {
        LocalDateTime now = LocalDateTime.of(2026, 7, 10, 12, 0);
        JobVersion version = new JobVersion();
        version.setCreatedAt(now.minusDays(7));
        version.setUpdatedAt(now.minusSeconds(30));

        assertFalse(ImageBuildTaskPoller.isTimedOut(version, 900, now));

        version.setUpdatedAt(now.minusSeconds(901));
        assertTrue(ImageBuildTaskPoller.isTimedOut(version, 900, now));
    }

    @Test
    void workerStartTimeUsesConfiguredTimeoutWithMinimumBoundary() {
        Instant now = Instant.parse("2026-08-11T02:00:00Z");

        assertFalse(ImageBuildTaskPoller.isTimedOut(now.minusSeconds(59), 10, now));
        assertTrue(ImageBuildTaskPoller.isTimedOut(now.minusSeconds(60), 10, now));
        assertFalse(ImageBuildTaskPoller.isTimedOut(now.minusSeconds(899), 900, now));
        assertTrue(ImageBuildTaskPoller.isTimedOut(now.minusSeconds(900), 900, now));
    }

    @Test
    @SuppressWarnings({"rawtypes", "unchecked"})
    void pollLoadsOnlyBoundedLightweightVersionRows() {
        JobVersionMapper mapper = mock(JobVersionMapper.class);
        when(mapper.selectList(any())).thenReturn(List.of());
        ImageBuildTaskPoller poller = new ImageBuildTaskPoller(
                mapper,
                mock(ImageBuildWorkerClient.class),
                mock(JobVersionService.class),
                new RayflowImagePublishProperties(null, null, 900));

        poller.poll();

        ArgumentCaptor<Wrapper<JobVersion>> captor = ArgumentCaptor.forClass((Class) Wrapper.class);
        verify(mapper).selectList(captor.capture());
        Wrapper<JobVersion> query = captor.getValue();
        String projection = query.getSqlSelect().toLowerCase();
        String sql = query.getTargetSql().toLowerCase();
        assertTrue(projection.contains("image_build_task_id"));
        assertFalse(projection.contains("snapshot_json"));
        assertFalse(projection.contains("image_publish_log"));
        assertTrue(sql.contains("limit 100"));
    }
}
