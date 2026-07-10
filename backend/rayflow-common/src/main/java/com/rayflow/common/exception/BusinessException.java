package com.rayflow.common.exception;

import com.rayflow.common.result.ResultCode;
import lombok.Getter;

/**
 * 业务异常
 */
@Getter
public class BusinessException extends RuntimeException {

    private final int code;
    private final int httpStatus;

    public BusinessException(String message) {
        super(message);
        this.code = 500;
        this.httpStatus = 500;
    }

    public BusinessException(int code, String message) {
        super(message);
        this.code = code;
        this.httpStatus = inferHttpStatus(code);
    }

    public BusinessException(int code, String message, Throwable cause) {
        super(message, cause);
        this.code = code;
        this.httpStatus = inferHttpStatus(code);
    }

    public BusinessException(int code, int httpStatus, String message) {
        super(message);
        this.code = code;
        this.httpStatus = httpStatus;
    }

    public BusinessException(int code, int httpStatus, String message, Throwable cause) {
        super(message, cause);
        this.code = code;
        this.httpStatus = httpStatus;
    }

    public BusinessException(ResultCode resultCode) {
        super(resultCode.getMessage());
        this.code = resultCode.getCode();
        this.httpStatus = inferHttpStatus(resultCode.getCode());
    }

    public BusinessException(ResultCode resultCode, String message) {
        super(message);
        this.code = resultCode.getCode();
        this.httpStatus = inferHttpStatus(resultCode.getCode());
    }

    private static int inferHttpStatus(int code) {
        return code >= 400 && code <= 599 ? code : 500;
    }
}
