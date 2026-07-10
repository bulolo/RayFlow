package com.rayflow.server.model.enums;

public enum PublishStatus {
    UNPUBLISHED,
    OUTDATED,
    PUBLISHED,
    BUILDING,
    FAILED;

    public String value() {
        return name();
    }
}
