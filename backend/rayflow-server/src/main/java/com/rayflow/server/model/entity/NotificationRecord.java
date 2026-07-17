package com.rayflow.server.model.entity;

import com.baomidou.mybatisplus.annotation.FieldFill;
import com.baomidou.mybatisplus.annotation.IdType;
import com.baomidou.mybatisplus.annotation.TableField;
import com.baomidou.mybatisplus.annotation.TableId;
import com.baomidou.mybatisplus.annotation.TableLogic;
import com.baomidou.mybatisplus.annotation.TableName;
import lombok.Data;

import java.time.LocalDateTime;

@Data
@TableName("rf_notification_record")
public class NotificationRecord {

    @TableId(type = IdType.AUTO)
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

    private Long tenantId;

    @TableField(fill = FieldFill.INSERT)
    private LocalDateTime createdAt;

    @TableField(fill = FieldFill.INSERT_UPDATE)
    private LocalDateTime updatedAt;

    @TableLogic
    private Integer deleted;
}
