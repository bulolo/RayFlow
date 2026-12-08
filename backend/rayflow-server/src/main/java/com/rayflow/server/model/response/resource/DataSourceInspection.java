package com.rayflow.server.model.response.resource;

import java.time.LocalDateTime;
import java.util.List;

public final class DataSourceInspection {

    private DataSourceInspection() {
    }

    public record Check(boolean reachable, String code, String message, LocalDateTime checkedAt) {
    }

    public record Namespace(String catalog, String schema) {
    }

    public record ObjectName(String name, String kind) {
    }

    public record Field(String name, String type, Boolean nullable) {
    }

    public record ObjectDetails(List<Field> fields, List<String> indexes) {
    }
}
