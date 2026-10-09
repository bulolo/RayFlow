package com.rayflow.server.controller;

import com.rayflow.server.security.RequireWorkspacePermission;

import com.baomidou.mybatisplus.core.metadata.IPage;
import com.rayflow.common.result.R;
import com.rayflow.server.model.request.resource.NotificationChannelRequest;
import com.rayflow.server.model.response.resource.NotificationChannelResponse;
import com.rayflow.server.model.entity.NotificationChannel;
import com.rayflow.server.model.vo.PageRequestParams;
import com.rayflow.server.model.vo.PageResponse;
import com.rayflow.server.service.NotificationChannelService;
import io.swagger.v3.oas.annotations.Operation;
import io.swagger.v3.oas.annotations.tags.Tag;
import jakarta.validation.Valid;
import lombok.RequiredArgsConstructor;
import org.springframework.web.bind.annotation.DeleteMapping;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

@Tag(name = "Notification Channel Management")
@RestController
@RequestMapping("/api/notification-channels")
@RequiredArgsConstructor
@RequireWorkspacePermission("alert")
public class NotificationChannelController {

    private final NotificationChannelService notificationChannelService;

    @Operation(summary = "获取当前工作空间告警渠道列表", operationId = "listNotificationChannels")
    @GetMapping
    public R<PageResponse<NotificationChannelResponse>> list(
            @RequestParam(name = "isPager", defaultValue = "0") int isPager,
            @RequestParam(name = "page", defaultValue = "1") int page,
            @RequestParam(name = "size", defaultValue = "10") int size,
            @RequestParam(name = "keyword", required = false) String keyword) {
        PageRequestParams pagination = PageRequestParams.of(isPager, page, size);
        if (!pagination.isPaged()) {
            return R.ok(PageResponse.fromList(notificationChannelService.listCurrentTenantChannels(keyword)));
        }
        IPage<NotificationChannel> channels = notificationChannelService.pageCurrentTenantChannels(
                pagination.toPage(),
                keyword
        );
        return R.ok(PageResponse.fromPage(channels, notificationChannelService::toResponse));
    }

    @Operation(summary = "创建告警渠道", operationId = "createNotificationChannel")
    @PostMapping
    public R<NotificationChannelResponse> create(@Valid @RequestBody NotificationChannelRequest request) {
        return R.ok(notificationChannelService.createChannel(request));
    }

    @Operation(summary = "更新告警渠道", operationId = "updateNotificationChannel")
    @PutMapping("/{id}")
    public R<NotificationChannelResponse> update(@PathVariable Long id, @Valid @RequestBody NotificationChannelRequest request) {
        return R.ok(notificationChannelService.updateChannel(id, request));
    }

    @Operation(summary = "删除告警渠道", operationId = "deleteNotificationChannel")
    @DeleteMapping("/{id}")
    public R<Void> delete(@PathVariable Long id) {
        notificationChannelService.deleteChannel(id);
        return R.ok();
    }

    @Operation(summary = "发送测试告警", operationId = "testNotificationChannel")
    @PostMapping("/{id}:test")
    public R<Boolean> test(@PathVariable Long id) {
        return R.ok(notificationChannelService.testChannel(id));
    }
}
