package com.rayflow.server.model.vo;

import com.baomidou.mybatisplus.core.metadata.IPage;

import java.util.List;

public record PageResponse<T>(List<T> list, Pagination pagination) {

    public static <T> PageResponse<T> from(IPage<T> page, int isPager) {
        long size = isPager == 1 ? page.getSize() : page.getRecords().size();
        return new PageResponse<>(
                page.getRecords(),
                new Pagination(isPager, page.getCurrent(), size, page.getTotal())
        );
    }

    public static <T> PageResponse<T> of(List<T> list) {
        return of(list, 0, 1, list.size());
    }

    public static <T> PageResponse<T> of(List<T> list, int isPager, int page, int size) {
        if (isPager != 1) {
            return new PageResponse<>(
                    list,
                    new Pagination(0, 1, list.size(), list.size())
            );
        }
        int safePage = Math.max(page, 1);
        int safeSize = Math.max(size, 1);
        int fromIndex = Math.min((safePage - 1) * safeSize, list.size());
        int toIndex = Math.min(fromIndex + safeSize, list.size());
        return new PageResponse<>(
                list.subList(fromIndex, toIndex),
                new Pagination(1, safePage, safeSize, list.size())
        );
    }

    public record Pagination(int is_pager, long page, long size, long total) {
    }
}
