package com.rayflow.server.model.dto;

import lombok.AllArgsConstructor;
import lombok.Data;

import java.util.List;

@Data
@AllArgsConstructor
public class NotificationChannelListResponse {

    private List<NotificationChannelResponse> list;
}
