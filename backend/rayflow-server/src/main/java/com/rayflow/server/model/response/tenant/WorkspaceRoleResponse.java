package com.rayflow.server.model.response.tenant;

import lombok.Builder;
import lombok.Data;

import java.time.LocalDateTime;
import java.util.List;

@Data
@Builder
public class WorkspaceRoleResponse {

    private Long id;
    private String systemKey;
    private String name;
    private String description;
    private List<String> permissionKeys;
    private Integer permissionCount;
    private Integer assignedMemberCount;
    private LocalDateTime createdAt;
    private LocalDateTime updatedAt;
}
