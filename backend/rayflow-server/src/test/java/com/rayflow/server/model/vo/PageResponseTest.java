package com.rayflow.server.model.vo;

import org.junit.jupiter.api.Test;

import java.util.List;

import static org.assertj.core.api.Assertions.assertThat;

class PageResponseTest {

    @Test
    void shouldBuildListResponseWithExplicitFactoryName() {
        PageResponse<String> response = PageResponse.fromList(List.of("a", "b"));

        assertThat(response.getList()).containsExactly("a", "b");
        assertThat(response.getPagination().isPager()).isZero();
        assertThat(response.getPagination().total()).isEqualTo(2);
    }
}
