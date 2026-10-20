package com.rayflow.server.model.request.resource;

import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.Pattern;
import jakarta.validation.constraints.Size;
import lombok.Data;

@Data
public class FlinkUdfDraftRequest {
    private Long id;
    @NotBlank @Size(max = 128) @Pattern(regexp = "[A-Za-z_][A-Za-z0-9_]*")
    private String udfName;
    @NotBlank @Size(max = 256) @Pattern(regexp = "[A-Za-z_$][A-Za-z0-9_$]*(\\.[A-Za-z_$][A-Za-z0-9_$]*)+")
    private String className;
    @NotBlank @Size(max = 256000)
    private String sourceCode;
}
