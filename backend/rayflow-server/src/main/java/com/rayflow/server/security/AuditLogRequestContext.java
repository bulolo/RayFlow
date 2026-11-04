package com.rayflow.server.security;

public final class AuditLogRequestContext {
    public static final String RECORD_ATTRIBUTE = AuditLogRequestContext.class.getName() + ".record";
    public static final String FAILURE_REASON_ATTRIBUTE = AuditLogRequestContext.class.getName() + ".failureReason";

    private AuditLogRequestContext() {
    }
}
