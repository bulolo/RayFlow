package com.rayflow.server.controller;

import com.rayflow.common.result.R;
import com.rayflow.server.model.dto.NotificationChannelRequest;
import com.rayflow.server.model.dto.NotificationChannelResponse;
import com.rayflow.server.model.vo.PageResponse;
import com.rayflow.server.service.NotificationChannelService;
import io.swagger.v3.oas.annotations.Operation;
import io.swagger.v3.oas.annotations.tags.Tag;
import jakarta.validation.Valid;
import lombok.RequiredArgsConstructor;
import org.springframework.util.StringUtils;
import org.springframework.web.bind.annotation.*;

import java.util.List;
import java.util.Locale;

@Tag(name = "Notification Channel Management")
@RestController
@RequestMapping("/api/notification-channels")
@RequiredArgsConstructor
public class NotificationChannelController {

    private final NotificationChannelService notificationChannelService;

    @Operation(summary = "获取当前组织告警渠道列表", operationId = "listNotificationChannels")
    @GetMapping
    public R<PageResponse<NotificationChannelResponse>> list(
            @RequestParam(name = "is_pager", defaultValue = "0") int isPager,
            @RequestParam(defaultValue = "1") int page,
            @RequestParam(defaultValue = "10") int size,
            @RequestParam(required = false) String keyword) {
        List<NotificationChannelResponse> channels = notificationChannelService.listCurrentTenantChannels();
        if (StringUtils.hasText(keyword)) {
            String normalized = keyword.trim().toLowerCase(Locale.ROOT);
            channels = channels.stream()
                    .filter(channel -> contains(channel.getName(), normalized)
                            || contains(channel.getType(), normalized)
                            || (channel.getConfig() != null && channel.getConfig().values().stream().anyMatch(value -> contains(value, normalized))))
                    .toList();
        }
        return R.ok(PageResponse.of(channels, isPager, page, size));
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

    private static boolean contains(String value, String keyword) {
        return value != null && value.toLowerCase(Locale.ROOT).contains(keyword);
    }
}
