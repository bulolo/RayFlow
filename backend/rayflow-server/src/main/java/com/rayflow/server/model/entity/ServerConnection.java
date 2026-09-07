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
@TableName("rf_server_connection")
public class ServerConnection {
    @TableId(type = IdType.AUTO)
    private Long id;
    private String connectionName;
    private String host;
    private Integer port;
    private String username;
    private String authType;
    private String encryptedPassword;
    private String encryptedPrivateKey;
    private String encryptedPassphrase;
    private String knownHosts;
    private String description;
    private String connectionStatus;
    private Long tenantId;
    @TableField(fill = FieldFill.INSERT)
    private LocalDateTime createdAt;
    @TableField(fill = FieldFill.INSERT_UPDATE)
    private LocalDateTime updatedAt;
    @TableLogic
    private Integer deleted;
}
