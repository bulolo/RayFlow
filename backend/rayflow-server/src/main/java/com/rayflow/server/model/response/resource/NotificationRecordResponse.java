package com.rayflow.server.model.response.resource;

import com.rayflow.server.model.entity.NotificationRecord;
import lombok.Builder;
import lombok.Data;

import java.time.LocalDateTime;

@Data
@Builder
public class NotificationRecordResponse {

    private Long id;
    private String title;
    private String content;
    private Long channelId;
    private String channelName;
    private String channelType;
    private String sourceType;
    private Long sourceId;
    private String sourceName;
    private String deliveryStatus;
    private String deliveryError;
    private LocalDateTime readAt;
    private LocalDateTime createdAt;

    public static NotificationRecordResponse from(NotificationRecord record) {
        return NotificationRecordResponse.builder()
                .id(record.getId())
                .title(record.getTitle())
                .content(record.getContent())
                .channelId(record.getChannelId())
                .channelName(record.getChannelName())
                .channelType(record.getChannelType())
                .sourceType(record.getSourceType())
                .sourceId(record.getSourceId())
                .sourceName(record.getSourceName())
                .deliveryStatus(record.getDeliveryStatus())
                .deliveryError(record.getDeliveryError())
                .readAt(record.getReadAt())
                .createdAt(record.getCreatedAt())
                .build();
    }
}
