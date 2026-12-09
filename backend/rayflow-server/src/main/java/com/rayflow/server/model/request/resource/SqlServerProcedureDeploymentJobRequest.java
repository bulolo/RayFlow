package com.rayflow.server.model.request.resource;

import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.Pattern;
import jakarta.validation.constraints.Size;
import lombok.Data;

@Data
public class SqlServerProcedureDeploymentJobRequest {
    @NotBlank @Size(max = 128) private String jobName;
    @Size(max = 64) private String groupName;
    @NotBlank @Size(max = 64000) private String sqlContent;
    @Pattern(regexp = "ACTIVE|INACTIVE") private String status = "ACTIVE";
    @Size(max = 2000) private String description;
}
