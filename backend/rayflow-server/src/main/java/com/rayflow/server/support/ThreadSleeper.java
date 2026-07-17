package com.rayflow.server.support;

import com.rayflow.common.exception.BusinessException;
import com.rayflow.common.result.ResultCode;

public final class ThreadSleeper {

    private ThreadSleeper() {
    }

    public static void sleepQuietly(long millis) {
        try {
            Thread.sleep(millis);
        } catch (InterruptedException e) {
            Thread.currentThread().interrupt();
        }
    }

    public static void sleepOrThrow(long millis, String interruptedMessage) {
        try {
            Thread.sleep(millis);
        } catch (InterruptedException e) {
            Thread.currentThread().interrupt();
            throw new BusinessException(ResultCode.BAD_REQUEST.getCode(), interruptedMessage);
        }
    }
}
