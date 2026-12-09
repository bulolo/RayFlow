package com.rayflow.server.model.request.resource;

import com.fasterxml.jackson.annotation.JsonProperty;
import com.rayflow.server.model.enums.DataSourceEngine;
import jakarta.validation.constraints.*;
import lombok.Data;
import lombok.ToString;
import java.util.List;

@Data
public class DataSourceConnectionRequest {
    @NotBlank @Size(max = 128)
    private String connectionName;
    @NotNull
    private DataSourceEngine engine;
    @NotBlank @Size(max = 512)
    private String address;
    @Min(1) @Max(65535)
    private Integer port;
    @Size(max = 128)
    private String databaseName;
    @Size(max = 128)
    private String namespaceName;
    private List<String> databaseSqlAllowedOperations;
    @Size(max = 128)
    private String username;
    @ToString.Exclude
    @JsonProperty(access = JsonProperty.Access.WRITE_ONLY)
    @Size(max = 1024)
    private String password;
    private boolean tls;
    @Pattern(regexp = "ACTIVE|INACTIVE")
    private String status = "ACTIVE";
    @Size(max = 512)
    private String description;
}
