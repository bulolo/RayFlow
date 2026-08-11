package com.rayflow.server.model.vo;

import org.junit.jupiter.api.Test;

import java.util.List;
import java.util.stream.IntStream;

import static org.junit.jupiter.api.Assertions.assertEquals;

class PageResponseTest {

    @Test
    void fullListResponseKeepsAllRecordsBeyondMaximumPageSize() {
        List<Integer> records = IntStream.range(0, 750).boxed().toList();

        PageResponse<Integer> response = PageResponse.fromList(records);

        assertEquals(750, response.getList().size());
        assertEquals(0, response.getPagination().isPager());
        assertEquals(750, response.getPagination().total());
        assertEquals(750, response.getPagination().size());
    }

    @Test
    void pageRequestPreservesFullListModeAndCapsRequestedSize() {
        PageRequestParams fullList = PageRequestParams.of(0, 1, 1_000);
        PageRequestParams paged = PageRequestParams.of(1, 1, 1_000);

        assertEquals(0, fullList.isPager());
        assertEquals(PageRequestParams.MAX_PAGE_SIZE, fullList.size());
        assertEquals(PageRequestParams.MAX_PAGE_SIZE, paged.size());
    }

    @Test
    void sliceResponsePreservesRemoteTotalAndPageMetadata() {
        PageResponse<String> response = PageResponse.fromSlice(List.of("a", "b"), 3, 2, 7);

        assertEquals(List.of("a", "b"), response.getList());
        assertEquals(1, response.getPagination().isPager());
        assertEquals(3, response.getPagination().page());
        assertEquals(2, response.getPagination().size());
        assertEquals(7, response.getPagination().total());
        assertEquals(4, response.getPagination().pages());
    }
}
