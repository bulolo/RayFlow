package com.rayflow.server.service;

import com.baomidou.mybatisplus.core.conditions.query.LambdaQueryWrapper;
import com.rayflow.server.mapper.NotificationChannelMapper;
import com.rayflow.server.model.constants.BuiltinResourceNames;
import com.rayflow.server.model.entity.NotificationChannel;
import lombok.RequiredArgsConstructor;
import org.springframework.stereotype.Service;

@Service
@RequiredArgsConstructor
public class BuiltinNotificationChannelProvisioner {

    public static final String CHANNEL_TYPE = "inapp";
    private static final String EMPTY_CONFIG_JSON = "{}";

    private final NotificationChannelMapper notificationChannelMapper;

    public NotificationChannel provision(Long tenantId) {
        NotificationChannel channel = notificationChannelMapper.selectOne(new LambdaQueryWrapper<NotificationChannel>()
                .eq(NotificationChannel::getTenantId, tenantId)
                .eq(NotificationChannel::getName, BuiltinResourceNames.IN_APP_NOTIFICATION_CHANNEL)
                .last("LIMIT 1"));
        if (channel == null) {
            channel = new NotificationChannel();
            channel.setTenantId(tenantId);
            channel.setName(BuiltinResourceNames.IN_APP_NOTIFICATION_CHANNEL);
        }

        channel.setType(CHANNEL_TYPE);
        channel.setConfigJson(EMPTY_CONFIG_JSON);
        channel.setEnabled(1);

        if (channel.getId() == null) {
            notificationChannelMapper.insert(channel);
        } else {
            notificationChannelMapper.updateById(channel);
        }
        return channel;
    }
}
