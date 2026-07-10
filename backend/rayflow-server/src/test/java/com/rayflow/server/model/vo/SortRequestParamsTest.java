package com.rayflow.server.model.vo;

import org.junit.jupiter.api.Test;

import java.util.Set;

import static org.assertj.core.api.Assertions.assertThat;

class SortRequestParamsTest {

    @Test
    void shouldNormalizeAllowedSortFieldAndAscendingOrder() {
        SortRequestParams params = SortRequestParams.of(
                " JOB_NAME ",
                "ASC",
                "updated_at",
                Set.of("updated_at", "job_name", "id"));

        assertThat(params.sortBy()).isEqualTo("job_name");
        assertThat(params.sortOrder()).isEqualTo("asc");
        assertThat(params.isAscending()).isTrue();
        assertThat(params.isSortBy("job_name")).isTrue();
    }

    @Test
    void shouldFallbackInvalidSortFieldAndOrder() {
        SortRequestParams params = SortRequestParams.of(
                "created_at",
                "invalid",
                "updated_at",
                Set.of("updated_at", "job_name", "id"));

        assertThat(params.sortBy()).isEqualTo("updated_at");
        assertThat(params.sortOrder()).isEqualTo("desc");
        assertThat(params.isAscending()).isFalse();
    }
}
