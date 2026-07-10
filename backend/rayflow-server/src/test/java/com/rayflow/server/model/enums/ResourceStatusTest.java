package com.rayflow.server.model.enums;

import org.junit.jupiter.api.Test;

import static org.assertj.core.api.Assertions.assertThat;

class ResourceStatusTest {

    @Test
    void shouldValidateActiveInactiveStatuses() {
        assertThat(ResourceStatus.isActiveInactive("ACTIVE")).isTrue();
        assertThat(ResourceStatus.isActiveInactive("INACTIVE")).isTrue();
        assertThat(ResourceStatus.isActiveInactive("UNREACHABLE")).isFalse();
    }
}
