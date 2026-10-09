package com.rayflow.server.controller;

import com.rayflow.server.security.RequireWorkspacePermission;

import com.baomidou.mybatisplus.core.metadata.IPage;
import com.rayflow.common.exception.BusinessException;
import com.rayflow.common.result.R;
import com.rayflow.server.model.response.resource.NotificationRecordResponse;
import com.rayflow.server.model.vo.PageRequestParams;
import com.rayflow.server.model.vo.PageResponse;
import com.rayflow.server.service.NotificationRecordService;
import io.swagger.v3.oas.annotations.Hidden;
import io.swagger.v3.oas.annotations.Operation;
import io.swagger.v3.oas.annotations.tags.Tag;
import lombok.RequiredArgsConstructor;
import org.springframework.http.MediaType;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;
import org.springframework.web.servlet.mvc.method.annotation.SseEmitter;

import java.io.IOException;
import java.util.Map;

@Tag(name = "Notification Records")
@RestController
@RequiredArgsConstructor
@RequireWorkspacePermission("alert")
public class NotificationRecordController {

    private final NotificationRecordService notificationRecordService;

    @Operation(summary = "查询告警投递记录", operationId = "listNotificationRecords")
    @RequireWorkspacePermission("alert:read")
    @GetMapping("/api/notifications")
    public R<PageResponse<NotificationRecordResponse>> list(
            @RequestParam(name = "isPager", defaultValue = "0") int isPager,
            @RequestParam(name = "page", defaultValue = "1") int page,
            @RequestParam(name = "size", defaultValue = "20") int size,
            @RequestParam(name = "keyword", required = false) String keyword,
            @RequestParam(name = "channelType", required = false) String channelType,
            @RequestParam(name = "sourceType", required = false) String sourceType,
            @RequestParam(name = "deliveryStatus", required = false) String deliveryStatus,
            @RequestParam(name = "readStatus", required = false) String readStatus) {
        PageRequestParams pagination = PageRequestParams.of(isPager, page, size);
        if (!pagination.isPaged()) {
            return R.ok(PageResponse.fromList(notificationRecordService.listRecent(
                    size,
                    keyword,
                    channelType,
                    sourceType,
                    deliveryStatus,
                    readStatus
            )));
        }
        IPage<NotificationRecordResponse> records = notificationRecordService.pageCurrentTenantRecords(
                pagination.toPage(),
                keyword,
                channelType,
                sourceType,
                deliveryStatus,
                readStatus
        );
        return R.ok(PageResponse.fromPage(records));
    }

    @Operation(summary = "标记通知已读", operationId = "markNotificationRecordRead")
    @RequireWorkspacePermission("alert:read")
    @PostMapping("/api/notifications/{id}:read")
    public R<NotificationRecordResponse> markRead(@PathVariable Long id) {
        return R.ok(notificationRecordService.markRead(id));
    }

    @Operation(summary = "标记全部通知已读", operationId = "markAllNotificationRecordsRead")
    @RequireWorkspacePermission("alert:read")
    @PostMapping("/api/notifications:read-all")
    public R<Void> markAllRead(@RequestParam(name = "channelType", required = false) String channelType) {
        notificationRecordService.markAllRead(channelType);
        return R.ok();
    }

    @Hidden
    @RequireWorkspacePermission("alert:read")
    @GetMapping(value = "/api/notifications/stream", produces = MediaType.TEXT_EVENT_STREAM_VALUE)
    public SseEmitter stream(
            @RequestParam(name = "tenantSlug", required = false) String tenantSlug,
            @RequestParam(name = "channelType", required = false) String channelType) {
        try {
            return notificationRecordService.subscribe(tenantSlug, channelType);
        } catch (BusinessException e) {
            SseEmitter emitter = new SseEmitter(0L);
            try {
                emitter.send(SseEmitter.event()
                        .name("error")
                        .data(Map.of(
                                "code", e.getCode(),
                                "message", e.getMessage()
                        )));
            } catch (IOException ignored) {
                // Client closed the stream before the error event could be written.
            }
            emitter.complete();
            return emitter;
        }
    }
}
