package com.rayflow.server.model.response.system;

import lombok.Builder;
import lombok.Data;

@Data
@Builder
public class PlatformBuiltinPluginResponse {
    private String pluginKey;
    private String name;
    private String description;
    private String pluginType;
    private String version;
}
