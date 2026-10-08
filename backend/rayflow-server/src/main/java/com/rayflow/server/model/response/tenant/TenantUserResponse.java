package com.rayflow.server.model.response.tenant;

import lombok.Builder;
import lombok.Data;
import lombok.AllArgsConstructor;
import lombok.NoArgsConstructor;

import java.time.LocalDateTime;
import java.util.List;

@Data
@Builder
@NoArgsConstructor
@AllArgsConstructor
public class TenantUserResponse {

    private Long id;
    private Long tenantId;
    private String username;
    private String nickname;
    private String email;
    private String role;
    private List<AssignedWorkspaceRole> workspaceRoles;
    private Integer status;
    private LocalDateTime lastLoginAt;
    private LocalDateTime createdAt;
    private LocalDateTime updatedAt;

    @Data
    @Builder
    public static class AssignedWorkspaceRole {
        private Long id;
        private String name;
        private String systemKey;
    }
}
