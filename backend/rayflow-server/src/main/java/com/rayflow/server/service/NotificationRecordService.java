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
import com.rayflow.server.model.entity.Tenant;
import com.rayflow.server.model.entity.User;
import com.rayflow.server.model.response.resource.NotificationRecordResponse;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.util.StringUtils;
import org.springframework.web.servlet.mvc.method.annotation.SseEmitter;

import java.io.IOException;
import java.time.LocalDateTime;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.CopyOnWriteArrayList;

@Slf4j
@Service
@RequiredArgsConstructor
public class NotificationRecordService extends ServiceImpl<NotificationRecordMapper, NotificationRecord> {

    private static final int DEFAULT_LIMIT = 20;
    private static final int MAX_LIMIT = 100;

    private final TenantAccessService tenantAccessService;
    private final TenantService tenantService;

    private final Map<Long, List<SseEmitter>> tenantEmitters = new ConcurrentHashMap<>();

    public List<NotificationRecordResponse> listRecent(Integer size) {
        int limitedSize = Math.max(1, Math.min(size == null ? DEFAULT_LIMIT : size, MAX_LIMIT));
        Long tenantId = tenantAccessService.requireCurrentTenantId();
        return buildTenantRecordQuery(tenantId)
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
    public void markAllRead() {
        Long tenantId = tenantAccessService.requireCurrentTenantId();
        lambdaUpdate()
                .eq(NotificationRecord::getTenantId, tenantId)
                .isNull(NotificationRecord::getReadAt)
                .set(NotificationRecord::getReadAt, LocalDateTime.now())
                .update();
    }

    public SseEmitter subscribe(String tenantSlug) {
        User user = tenantAccessService.requireCurrentUser();
        Tenant tenant = tenantService.resolveTenantForUser(user.getId(), tenantSlug);
        SseEmitter emitter = new SseEmitter(0L);
        tenantEmitters.computeIfAbsent(tenant.getId(), ignored -> new CopyOnWriteArrayList<>()).add(emitter);
        emitter.onCompletion(() -> removeEmitter(tenant.getId(), emitter));
        emitter.onTimeout(() -> removeEmitter(tenant.getId(), emitter));
        emitter.onError(ignored -> removeEmitter(tenant.getId(), emitter));
        try {
            emitter.send(SseEmitter.event()
                    .name("connected")
                    .data(Map.of("tenantId", tenant.getId())));
        } catch (IOException e) {
            removeEmitter(tenant.getId(), emitter);
        }
        return emitter;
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
        query.eq(StringUtils.hasText(trimToNull(sourceType)), NotificationRecord::getSourceType, trimToNull(sourceType));
        query.eq(StringUtils.hasText(trimToNull(deliveryStatus)), NotificationRecord::getDeliveryStatus, trimToNull(deliveryStatus));
        if ("unread".equalsIgnoreCase(trimToNull(readStatus))) {
            query.isNull(NotificationRecord::getReadAt);
        } else if ("read".equalsIgnoreCase(trimToNull(readStatus))) {
            query.isNotNull(NotificationRecord::getReadAt);
        }
    }

    private void broadcast(NotificationRecord record) {
        List<SseEmitter> emitters = tenantEmitters.get(record.getTenantId());
        if (emitters == null || emitters.isEmpty()) {
            return;
        }
        NotificationRecordResponse payload = NotificationRecordResponse.from(record);
        List<SseEmitter> failed = new ArrayList<>();
        for (SseEmitter emitter : List.copyOf(emitters)) {
            try {
                emitter.send(SseEmitter.event().name("notification").data(payload));
            } catch (IOException e) {
                failed.add(emitter);
                log.debug("Remove closed notification SSE emitter for tenant {}", record.getTenantId());
            }
        }
        failed.forEach(emitter -> removeEmitter(record.getTenantId(), emitter));
    }

    private void removeEmitter(Long tenantId, SseEmitter emitter) {
        List<SseEmitter> emitters = tenantEmitters.get(tenantId);
        if (emitters == null) {
            return;
        }
        emitters.remove(emitter);
        if (emitters.isEmpty()) {
            tenantEmitters.remove(tenantId);
        }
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
