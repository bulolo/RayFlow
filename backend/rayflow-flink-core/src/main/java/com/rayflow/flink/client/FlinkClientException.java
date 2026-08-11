package com.rayflow.flink.client;

/**
 * Flink REST/SQL Gateway client operation failed.
 */
public class FlinkClientException extends RuntimeException {

    public FlinkClientException(String message) {
        super(message);
    }

    public FlinkClientException(String message, Throwable cause) {
        super(message, cause);
    }
}
