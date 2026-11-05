package com.rayflow.server.security;

import com.rayflow.common.result.R;
import com.rayflow.common.result.ResultCode;
import com.rayflow.server.model.response.resource.BatchOperationResponse;
import jakarta.servlet.http.HttpServletRequest;
import org.springframework.core.MethodParameter;
import org.springframework.http.MediaType;
import org.springframework.http.ResponseEntity;
import org.springframework.http.converter.HttpMessageConverter;
import org.springframework.http.server.ServerHttpRequest;
import org.springframework.http.server.ServerHttpResponse;
import org.springframework.http.server.ServletServerHttpRequest;
import org.springframework.web.bind.annotation.RestControllerAdvice;
import org.springframework.web.servlet.mvc.method.annotation.ResponseBodyAdvice;
import org.springframework.util.StringUtils;

/**
 * Captures application-level failures that use HTTP 200 with the standard response envelope.
 */
@RestControllerAdvice
public class AuditLogResponseAdvice implements ResponseBodyAdvice<Object> {

    @Override
    public boolean supports(MethodParameter returnType,
                            Class<? extends HttpMessageConverter<?>> converterType) {
        Class<?> returnClass = returnType.getParameterType();
        return R.class.isAssignableFrom(returnClass) || ResponseEntity.class.isAssignableFrom(returnClass);
    }

    @Override
    public Object beforeBodyWrite(Object body, MethodParameter returnType, MediaType selectedContentType,
                                  Class<? extends HttpMessageConverter<?>> selectedConverterType,
                                  ServerHttpRequest request, ServerHttpResponse response) {
        if (!(request instanceof ServletServerHttpRequest servletRequest) || !(body instanceof R<?> result)) {
            return body;
        }
        String failure = failureReason(result);
        if (StringUtils.hasText(failure)) {
            HttpServletRequest httpRequest = servletRequest.getServletRequest();
            httpRequest.setAttribute(AuditLogRequestContext.FAILURE_REASON_ATTRIBUTE, failure);
        }
        return body;
    }

    private static String failureReason(R<?> result) {
        if (result.getCode() != ResultCode.SUCCESS.getCode()) {
            return StringUtils.hasText(result.getMsg()) ? result.getMsg() : "接口返回失败";
        }
        if (Boolean.FALSE.equals(result.getData())) {
            return "操作未成功（接口返回 false）";
        }
        if (result.getData() instanceof BatchOperationResponse batch && batch.getFailed() > 0) {
            return "批量操作部分失败：成功 " + batch.getSucceeded() + "，失败 " + batch.getFailed();
        }
        return null;
    }
}
