package com.rayflow.server.model.vo;

import org.junit.jupiter.api.Test;

import java.util.Set;

import static org.assertj.core.api.Assertions.assertThat;

class SortRequestParamsTest {

    @Test
    void shouldNormalizeAllowedSortFieldAndAscendingOrder() {
        SortRequestParams params = SortRequestParams.of(
                " jobName ",
                "ASC",
                "updatedAt",
                Set.of("updatedAt", "jobName", "id"));

        assertThat(params.sort()).isEqualTo("jobName");
        assertThat(params.order()).isEqualTo("asc");
        assertThat(params.isAscending()).isTrue();
        assertThat(params.isSort("jobName")).isTrue();
    }

    @Test
    void shouldFallbackInvalidSortFieldAndOrder() {
        SortRequestParams params = SortRequestParams.of(
                "createdAt",
                "invalid",
                "updatedAt",
                Set.of("updatedAt", "jobName", "id"));

        assertThat(params.sort()).isEqualTo("updatedAt");
        assertThat(params.order()).isEqualTo("desc");
        assertThat(params.isAscending()).isFalse();
    }
}
