package com.rayflow.server.common;

import com.rayflow.common.exception.BusinessException;
import com.rayflow.common.result.ResultCode;
import org.junit.jupiter.api.Test;

import static org.assertj.core.api.Assertions.assertThat;

class BusinessExceptionTest {

    @Test
    void shouldInferHttpStatusForHttpLikeCode() {
        BusinessException exception = new BusinessException(ResultCode.BAD_REQUEST);

        assertThat(exception.getCode()).isEqualTo(ResultCode.BAD_REQUEST.getCode());
        assertThat(exception.getHttpStatus()).isEqualTo(400);
    }

    @Test
    void shouldAllowBusinessCodeAndHttpStatusToDiffer() {
        BusinessException exception = new BusinessException(300001, 400, "invalid flink job");

        assertThat(exception.getCode()).isEqualTo(300001);
        assertThat(exception.getHttpStatus()).isEqualTo(400);
    }
}
