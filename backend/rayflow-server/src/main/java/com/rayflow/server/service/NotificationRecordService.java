package com.rayflow.server.service;

import com.baomidou.mybatisplus.core.metadata.IPage;
import com.baomidou.mybatisplus.extension.conditions.query.LambdaQueryChainWrapper;
import com.baomidou.mybatisplus.extension.plugins.pagination.Page;
import com.baomidou.mybatisplus.extension.service.impl.ServiceImpl;
import com.rayflow.common.exception.BusinessException;
import com.rayflow.common.result.ResultCode;
import com.rayflow.server.mapper.NotificationRecordMapper;
import com.rayflow.server.model.entity.NotificationChannel;
import com.rayflow.server.model.entity.NotificationRecord;
import com.rayflow.server.model.response.resource.NotificationRecordResponse;
import lombok.extern.slf4j.Slf4j;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.util.Assert;
import org.springframework.util.StringUtils;
import org.springframework.web.servlet.mvc.method.annotation.SseEmitter;

import java.io.IOException;
import java.time.LocalDateTime;
import java.util.List;
import java.util.Map;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.CopyOnWriteArrayList;

@Slf4j
@Service
public class NotificationRecordService extends ServiceImpl<NotificationRecordMapper, NotificationRecord> {

    static final String DB_SQL_JOB_SOURCE = "DB_SQL_JOB";
    private static final String LEGACY_DB_SQL_JOB_SOURCE = "STARROCKS_SQL_JOB";
    private static final int DEFAULT_LIMIT = 20;
    private static final int MAX_LIMIT = 100;

    private final TenantAccessService tenantAccessService;
    private final long streamTimeoutMs;

    private final Map<Long, List<SseSubscription>> tenantEmitters = new ConcurrentHashMap<>();

    public NotificationRecordService(
            TenantAccessService tenantAccessService,
            @Value("${rayflow.notifications.stream-timeout-ms:600000}") long streamTimeoutMs) {
        Assert.isTrue(streamTimeoutMs > 0, "The notification stream timeout must be positive");
        this.tenantAccessService = tenantAccessService;
        this.streamTimeoutMs = streamTimeoutMs;
    }

    public List<NotificationRecordResponse> listRecent(
            Integer size,
            String keyword,
            String channelType,
            String sourceType,
            String deliveryStatus,
            String readStatus) {
        int limitedSize = Math.max(1, Math.min(size == null ? DEFAULT_LIMIT : size, MAX_LIMIT));
        Long tenantId = tenantAccessService.requireCurrentTenantId();
        LambdaQueryChainWrapper<NotificationRecord> query = buildTenantRecordQuery(tenantId);
        applyRecordFilters(query, keyword, channelType, sourceType, deliveryStatus, readStatus);
        return query
                .last("LIMIT " + limitedSize)
                .list()
                .stream()
                .map(NotificationRecordResponse::from)
                .toList();
    }

    public IPage<NotificationRecordResponse> pageCurrentTenantRecords(
            Page<NotificationRecord> page,
            String keyword,
            String channelType,
            String sourceType,
            String deliveryStatus,
            String readStatus) {
        Long tenantId = tenantAccessService.requireCurrentTenantId();
        LambdaQueryChainWrapper<NotificationRecord> query = buildTenantRecordQuery(tenantId);
        applyRecordFilters(query, keyword, channelType, sourceType, deliveryStatus, readStatus);
        return query
                .page(page)
                .convert(NotificationRecordResponse::from);
    }

    @Transactional
    public NotificationRecordResponse markRead(Long id) {
        Long tenantId = tenantAccessService.requireCurrentTenantId();
        NotificationRecord record = lambdaQuery()
                .eq(NotificationRecord::getId, id)
                .eq(NotificationRecord::getTenantId, tenantId)
                .last("LIMIT 1")
                .one();
        if (record == null) {
            throw new BusinessException(ResultCode.NOT_FOUND);
        }
        if (record.getReadAt() == null) {
            record.setReadAt(LocalDateTime.now());
            updateById(record);
        }
        return NotificationRecordResponse.from(record);
    }

    @Transactional
    public void markAllRead(String channelType) {
        Long tenantId = tenantAccessService.requireCurrentTenantId();
        lambdaUpdate()
                .eq(NotificationRecord::getTenantId, tenantId)
                .eq(StringUtils.hasText(trimToNull(channelType)), NotificationRecord::getChannelType, trimToNull(channelType))
                .isNull(NotificationRecord::getReadAt)
                .set(NotificationRecord::getReadAt, LocalDateTime.now())
                .update();
    }

    public SseEmitter subscribe(String channelType) throws IOException {
        Long tenantId = tenantAccessService.requireCurrentTenantId();
        SseEmitter emitter = new SseEmitter(streamTimeoutMs);
        SseSubscription subscription = new SseSubscription(emitter, trimToNull(channelType));
        emitter.onCompletion(() -> removeEmitter(tenantId, subscription));
        emitter.onTimeout(() -> {
            removeEmitter(tenantId, subscription);
            emitter.complete();
        });
        emitter.onError(ignored -> removeEmitter(tenantId, subscription));
        emitter.send(SseEmitter.event()
                .name("connected")
                .data(Map.of("tenantId", tenantId)));
        tenantEmitters.compute(tenantId, (id, subscriptions) -> {
            List<SseSubscription> active = subscriptions == null ? new CopyOnWriteArrayList<>() : subscriptions;
            active.add(subscription);
            return active;
        });
        return emitter;
    }

    @Scheduled(fixedDelayString = "${rayflow.notifications.heartbeat-interval-ms:20000}",
            scheduler = "notificationHeartbeatTaskScheduler")
    public void sendStreamHeartbeats() {
        tenantEmitters.forEach((tenantId, subscriptions) -> {
            for (SseSubscription subscription : subscriptions) {
                sendEvent(tenantId, subscription, SseEmitter.event().comment("heartbeat"));
            }
        });
    }

    public void recordInApp(NotificationChannel channel, String title, String content) {
        recordInApp(channel, title, content, null, null, null);
    }

    public void recordInApp(
            NotificationChannel channel,
            String title,
            String content,
            String sourceType,
            Long sourceId,
            String sourceName) {
        NotificationRecord record = createDeliveryRecord(channel, title, content, "SUCCESS", null, sourceType, sourceId, sourceName);
        broadcast(record);
    }

    public NotificationRecord createDeliveryRecord(NotificationChannel channel, String title, String content, String status, String error) {
        return createDeliveryRecord(channel, title, content, status, error, null, null, null);
    }

    public NotificationRecord createDeliveryRecord(
            NotificationChannel channel,
            String title,
            String content,
            String status,
            String error,
            String sourceType,
            Long sourceId,
            String sourceName) {
        NotificationRecord record = new NotificationRecord();
        record.setTitle(title);
        record.setContent(content);
        record.setChannelId(channel.getId());
        record.setChannelName(channel.getName());
        record.setChannelType(channel.getType());
        record.setSourceType(sourceType);
        record.setSourceId(sourceId);
        record.setSourceName(sourceName);
        record.setDeliveryStatus(status);
        record.setDeliveryError(abbreviate(error, 4000));
        record.setTenantId(channel.getTenantId());
        save(record);
        return record;
    }

    public void markDeliverySucceeded(NotificationRecord record) {
        updateDelivery(record, "SUCCESS", null);
    }

    public void markDeliveryFailed(NotificationRecord record, String error) {
        updateDelivery(record, "FAILED", error);
    }

    private void updateDelivery(NotificationRecord record, String status, String error) {
        if (record == null || record.getId() == null) {
            return;
        }
        record.setDeliveryStatus(status);
        record.setDeliveryError(abbreviate(error, 4000));
        updateById(record);
        broadcast(record);
    }

    private LambdaQueryChainWrapper<NotificationRecord> buildTenantRecordQuery(Long tenantId) {
        return lambdaQuery()
                .eq(NotificationRecord::getTenantId, tenantId)
                .orderByDesc(NotificationRecord::getCreatedAt);
    }

    private void applyRecordFilters(
            LambdaQueryChainWrapper<NotificationRecord> query,
            String keyword,
            String channelType,
            String sourceType,
            String deliveryStatus,
            String readStatus) {
        String normalizedKeyword = trimToNull(keyword);
        if (StringUtils.hasText(normalizedKeyword)) {
            query.and(wrapper -> wrapper
                    .like(NotificationRecord::getTitle, normalizedKeyword)
                    .or()
                    .like(NotificationRecord::getContent, normalizedKeyword)
                    .or()
                    .like(NotificationRecord::getChannelName, normalizedKeyword)
                    .or()
                    .like(NotificationRecord::getSourceName, normalizedKeyword)
                    .or()
                    .like(NotificationRecord::getDeliveryError, normalizedKeyword));
        }
        query.eq(StringUtils.hasText(trimToNull(channelType)), NotificationRecord::getChannelType, trimToNull(channelType));
        String normalizedSource = trimToNull(sourceType);
        if (DB_SQL_JOB_SOURCE.equals(normalizedSource) || LEGACY_DB_SQL_JOB_SOURCE.equals(normalizedSource)) {
            query.in(NotificationRecord::getSourceType, DB_SQL_JOB_SOURCE, LEGACY_DB_SQL_JOB_SOURCE);
        } else if (normalizedSource != null) {
            query.eq(NotificationRecord::getSourceType, normalizedSource);
        }
        query.eq(StringUtils.hasText(trimToNull(deliveryStatus)), NotificationRecord::getDeliveryStatus, trimToNull(deliveryStatus));
        if ("unread".equalsIgnoreCase(trimToNull(readStatus))) {
            query.isNull(NotificationRecord::getReadAt);
        } else if ("read".equalsIgnoreCase(trimToNull(readStatus))) {
            query.isNotNull(NotificationRecord::getReadAt);
        }
    }

    private void broadcast(NotificationRecord record) {
        List<SseSubscription> subscriptions = tenantEmitters.get(record.getTenantId());
        if (subscriptions == null || subscriptions.isEmpty()) {
            return;
        }
        NotificationRecordResponse payload = NotificationRecordResponse.from(record);
        for (SseSubscription subscription : subscriptions) {
            if (subscription.channelType() != null && !subscription.channelType().equals(record.getChannelType())) {
                continue;
            }
            sendEvent(record.getTenantId(), subscription, SseEmitter.event().name("notification").data(payload));
        }
    }

    private void sendEvent(Long tenantId, SseSubscription subscription, SseEmitter.SseEventBuilder event) {
        try {
            subscription.emitter().send(event);
        } catch (IOException | IllegalStateException e) {
            // The servlet container handles async completion on a socket write failure.
            removeEmitter(tenantId, subscription);
            log.debug("Remove closed notification SSE emitter for tenant {}", tenantId, e);
        }
    }

    private void removeEmitter(Long tenantId, SseSubscription subscription) {
        tenantEmitters.computeIfPresent(tenantId, (id, subscriptions) -> {
            subscriptions.remove(subscription);
            return subscriptions.isEmpty() ? null : subscriptions;
        });
    }

    private record SseSubscription(SseEmitter emitter, String channelType) {
    }

    private static String abbreviate(String value, int maxLength) {
        if (value == null || value.length() <= maxLength) {
            return value;
        }
        return value.substring(0, maxLength);
    }

    private static String trimToNull(String value) {
        return StringUtils.hasText(value) ? value.trim() : null;
    }
}
