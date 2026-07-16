package com.rayflow.server.controller;

import com.rayflow.common.result.R;
import com.rayflow.server.model.response.resource.NotificationRecordResponse;
import com.rayflow.server.service.NotificationRecordService;
import io.swagger.v3.oas.annotations.Hidden;
import io.swagger.v3.oas.annotations.Operation;
import io.swagger.v3.oas.annotations.tags.Tag;
import lombok.RequiredArgsConstructor;
import org.springframework.http.MediaType;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;
import org.springframework.web.servlet.mvc.method.annotation.SseEmitter;

import java.util.List;

@Tag(name = "Notification Records")
@RestController
@RequestMapping("/api/notifications")
@RequiredArgsConstructor
public class NotificationRecordController {

    private final NotificationRecordService notificationRecordService;

    @Operation(summary = "查询站内通知历史", operationId = "listNotificationRecords")
    @GetMapping
    public R<List<NotificationRecordResponse>> list(@RequestParam(name = "limit", required = false) Integer limit) {
        return R.ok(notificationRecordService.listRecent(limit));
    }

    @Hidden
    @GetMapping(value = "/stream", produces = MediaType.TEXT_EVENT_STREAM_VALUE)
    public SseEmitter stream(@RequestParam(name = "tenantSlug", required = false) String tenantSlug) {
        return notificationRecordService.subscribe(tenantSlug);
    }
}
