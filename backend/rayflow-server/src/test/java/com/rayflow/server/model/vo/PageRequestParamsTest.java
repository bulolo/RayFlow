package com.rayflow.server.model.vo;

import org.junit.jupiter.api.Test;

import static org.assertj.core.api.Assertions.assertThat;

class PageRequestParamsTest {

    @Test
    void shouldNormalizePagedRequest() {
        PageRequestParams params = PageRequestParams.of(1, -3, 0);

        assertThat(params.isPaged()).isTrue();
        assertThat(params.isPager()).isEqualTo(1);
        assertThat(params.page()).isEqualTo(1);
        assertThat(params.size()).isEqualTo(1);
        assertThat(params.toPage().getCurrent()).isEqualTo(1);
        assertThat(params.toPage().getSize()).isEqualTo(1);
    }

    @Test
    void shouldTreatNonOneIsPagerAsListAllRequest() {
        PageRequestParams params = PageRequestParams.of(2, 3, 20);

        assertThat(params.isPaged()).isFalse();
        assertThat(params.isPager()).isEqualTo(0);
        assertThat(params.page()).isEqualTo(3);
        assertThat(params.size()).isEqualTo(20);
    }

    @Test
    void shouldClampExcessivePageSize() {
        PageRequestParams params = PageRequestParams.of(1, 1, 10_000);

        assertThat(params.size()).isEqualTo(PageRequestParams.MAX_PAGE_SIZE);
    }
}
