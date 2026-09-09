package com.rayflow.server.service;

import com.rayflow.server.model.response.flink.FlinkSqlPreviewResponse;
import org.junit.jupiter.api.Test;
import java.time.Clock;
import java.time.Duration;
import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.Mockito.*;

class FlinkSqlPreviewResultStoreTest {
    @Test
    void retainsLongPreviewSessionsWhileOtherPreviewsStart() {
        Clock clock = mock(Clock.class);
        when(clock.millis()).thenReturn(0L);
        var store = new FlinkSqlPreviewResultStore(clock);
        String id = store.create(Duration.ofMinutes(30).toMillis());
        var first = new FlinkSqlPreviewResponse();
        store.update(id, first);
        when(clock.millis()).thenReturn(Duration.ofMinutes(15).toMillis());
        store.create(60000);
        assertThat(store.get(id)).isSameAs(first);
        var result = new FlinkSqlPreviewResponse();
        store.update(id, result);
        assertThat(store.get(id)).isSameAs(result);
        store.remove(id);
        assertThat(store.get(id)).isNull();
    }

    @Test
    void retainsIdleStreamingPreviewUntilExplicitCleanup() {
        Clock clock = mock(Clock.class);
        when(clock.millis()).thenReturn(0L);
        var store = new FlinkSqlPreviewResultStore(clock);
        String id = store.create(60000, true);
        when(clock.millis()).thenReturn(Duration.ofHours(2).toMillis());
        store.create(60000);
        var result = new FlinkSqlPreviewResponse();
        store.update(id, result);
        assertThat(store.get(id)).isSameAs(result);
        store.remove(id);
        assertThat(store.get(id)).isNull();
    }

    @Test
    void cleansAbandonedSessionsAfterDeadlineAndGracePeriod() {
        Clock clock = mock(Clock.class);
        when(clock.millis()).thenReturn(0L);
        var store = new FlinkSqlPreviewResultStore(clock);
        String id = store.create(60000);
        store.update(id, new FlinkSqlPreviewResponse());
        when(clock.millis()).thenReturn(Duration.ofMinutes(12).toMillis());
        store.create(60000);
        assertThat(store.get(id)).isNull();
    }
}
