package com.rayflow.server.model.request.resource;

import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Pattern;
import jakarta.validation.constraints.Size;
import lombok.Data;

@Data
public class FlinkUdfBuildRequest {
    @NotNull
    private Long clusterId;

    @NotBlank
    @Size(max = 128)
    @Pattern(regexp = "[A-Za-z_][A-Za-z0-9_]*")
    private String udfName;
    /** Unique job-scoped artifact key; SQL function names may be shared by different jobs. */
    private String artifactName;
    @NotBlank
    @Size(max = 64)
    @Pattern(regexp = "[A-Za-z0-9][A-Za-z0-9._-]*")
    private String udfVersion;
    @NotBlank
    @Size(max = 256)
    @Pattern(regexp = "[A-Za-z_$][A-Za-z0-9_$]*(\\.[A-Za-z_$][A-Za-z0-9_$]*)+")
    private String className;
    @NotBlank
    @Size(max = 256000)
    private String sourceCode;
}
