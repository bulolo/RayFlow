package com.rayflow.server.model.vo;

import com.baomidou.mybatisplus.extension.plugins.pagination.Page;

/**
 * Common query pagination contract.
 *
 * is_pager=1 means paged query; any other value means list-all query.
 */
public final class PageRequestParams {

    private final int isPager;
    private final long page;
    private final long size;

    private PageRequestParams(int isPager, long page, long size) {
        this.isPager = isPager == 1 ? 1 : 0;
        this.page = Math.max(page, 1);
        this.size = Math.max(size, 1);
    }

    public static PageRequestParams of(int isPager, long page, long size) {
        return new PageRequestParams(isPager, page, size);
    }

    public boolean isPaged() {
        return isPager == 1;
    }

    public int isPager() {
        return isPager;
    }

    public long page() {
        return page;
    }

    public long size() {
        return size;
    }

    public <T> Page<T> toPage() {
        return new Page<>(page, size);
    }
}
