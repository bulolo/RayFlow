package com.rayflow.server.model.vo;

import com.baomidou.mybatisplus.core.metadata.IPage;
import com.fasterxml.jackson.annotation.JsonProperty;
import io.swagger.v3.oas.annotations.media.Schema;

import java.util.List;
import java.util.function.Function;

/**
 * 统一分页响应，仅保留 list/pagination 格式。
 */
@Schema(requiredProperties = {"list", "pagination"})
public final class PageResponse<T> {

    private final List<T> list;
    private final Pagination pagination;

    private PageResponse(List<T> list, Pagination pagination) {
        this.list = list;
        this.pagination = pagination;
    }

    public static <T> PageResponse<T> fromPage(IPage<T> page) {
        return fromPage(page, page.getRecords());
    }

    public static <S, T> PageResponse<T> fromPage(IPage<S> page, Function<S, T> mapper) {
        return fromPage(page, page.getRecords().stream().map(mapper).toList());
    }

    public static <T> PageResponse<T> fromPage(IPage<?> page, List<T> records) {
        // MyBatis-Plus uses a negative page size to disable pagination and counting.
        if (page.getSize() < 0) {
            return fromList(records);
        }
        return new PageResponse<>(
                records,
                new Pagination(1, page.getCurrent(), page.getSize(), page.getTotal(), page.getPages())
        );
    }

    public static <T> PageResponse<T> fromList(List<T> list) {
        long total = list.size();
        long size = total == 0 ? 0 : total;
        long pages = total == 0 ? 0 : 1;
        return new PageResponse<>(list, new Pagination(0, 1, size, total, pages));
    }

    public static <T> PageResponse<T> fromPagedList(List<T> list, long page, long size) {
        long total = list.size();
        long safePage = Math.max(page, 1);
        long safeSize = Math.max(size, 1);
        long from = Math.min((safePage - 1) * safeSize, total);
        long to = Math.min(from + safeSize, total);
        long pages = total == 0 ? 0 : (long) Math.ceil((double) total / safeSize);
        return new PageResponse<>(
                list.subList(Math.toIntExact(from), Math.toIntExact(to)),
                new Pagination(1, safePage, safeSize, total, pages)
        );
    }

    public static <T> PageResponse<T> fromSlice(List<T> records, long page, long size, long total) {
        long safePage = Math.max(page, 1);
        long safeSize = Math.max(size, 1);
        long safeTotal = Math.max(total, 0);
        long pages = safeTotal == 0 ? 0 : (long) Math.ceil((double) safeTotal / safeSize);
        return new PageResponse<>(records, new Pagination(1, safePage, safeSize, safeTotal, pages));
    }

    public static <S, T> PageResponse<T> fromList(List<S> list, Function<S, T> mapper) {
        return fromList(list.stream().map(mapper).toList());
    }

    @JsonProperty("list")
    public List<T> getList() {
        return list;
    }

    @JsonProperty("pagination")
    public Pagination getPagination() {
        return pagination;
    }

    @Schema(requiredProperties = {"isPager", "page", "size", "total", "pages"})
    public record Pagination(
            @JsonProperty("isPager") int isPager,
            @JsonProperty("page") long page,
            @JsonProperty("size") long size,
            @JsonProperty("total") long total,
            @JsonProperty("pages") long pages
    ) {
    }
}
