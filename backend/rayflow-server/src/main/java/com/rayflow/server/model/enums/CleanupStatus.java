package com.rayflow.server.model.enums;

public enum CleanupStatus {
    NOT_REQUIRED,
    PENDING,
    CLEANING,
    SUCCEEDED,
    FAILED;

    public String value() {
        return name();
    }
}
