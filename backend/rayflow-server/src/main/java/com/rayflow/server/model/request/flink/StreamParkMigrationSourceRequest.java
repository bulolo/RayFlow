package com.rayflow.server.model.request.flink;

import jakarta.validation.constraints.Max;
import jakarta.validation.constraints.Min;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Size;
import lombok.Data;

@Data
public class StreamParkMigrationSourceRequest {
    @NotBlank @Size(max = 255) private String host;
    @NotNull @Min(1) @Max(65535) private Integer port;
    @NotBlank @Size(max = 128) private String databaseName;
    @NotBlank @Size(max = 128) private String username;
    @Size(max = 4096) private String password;
}
