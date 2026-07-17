package com.rayflow.server.service;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.rayflow.server.model.entity.NotificationChannel;
import org.junit.jupiter.api.Test;

import java.util.Map;

import static org.mockito.ArgumentMatchers.contains;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.verify;

class NotificationDeliveryServiceTest {

    private final NotificationRecordService notificationRecordService = mock(NotificationRecordService.class);
    private final NotificationDeliveryService service = new NotificationDeliveryService(new ObjectMapper(), notificationRecordService);

    @Test
    void testMessageRecordsChannelTestSourceForInAppChannel() {
        NotificationChannel channel = new NotificationChannel();
        channel.setId(12L);
        channel.setName("站内通知");
        channel.setType("inapp");

        service.sendTestMessage(channel, Map.of());

        verify(notificationRecordService).recordInApp(
                eq(channel),
                contains("通知渠道测试"),
                contains("测试消息"),
                eq("CHANNEL_TEST"),
                eq(12L),
                eq("站内通知"));
    }
}
