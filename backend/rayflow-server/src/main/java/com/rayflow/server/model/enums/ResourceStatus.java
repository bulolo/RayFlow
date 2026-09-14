package com.rayflow.server.model.enums;

public enum ResourceStatus {
    ACTIVE,
    INACTIVE,
    RUNNING,
    STARTING,
    STOPPING,
    STOPPED,
    UNREACHABLE,
    NOT_CONFIGURED,
    CREATED;

    public String value() {
        return name();
    }

    public static boolean isActiveInactive(String status) {
        return ACTIVE.value().equals(status) || INACTIVE.value().equals(status);
    }
}
