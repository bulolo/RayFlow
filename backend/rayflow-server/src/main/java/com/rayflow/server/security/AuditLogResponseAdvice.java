package com.rayflow.server.security;

import com.rayflow.common.result.R;
import com.rayflow.common.result.ResultCode;
import com.rayflow.server.model.response.flink.FlinkClusterCheckResponse;
import com.rayflow.server.model.response.flink.FlinkSqlValidateResponse;
import com.rayflow.server.model.response.job.JobImportValidationResponse;
import com.rayflow.server.model.response.resource.BatchOperationResponse;
import com.rayflow.server.model.response.resource.DataSourceInspection;
import com.rayflow.server.model.response.scheduler.SchedulerValidationResponse;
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
        Object data = result.getData();
        if (Boolean.FALSE.equals(data)) {
            return "操作未成功（接口返回 false）";
        }
        if (data instanceof BatchOperationResponse batch && batch.getFailed() > 0) {
            return "批量操作部分失败：成功 " + batch.getSucceeded() + "，失败 " + batch.getFailed();
        }
        if (data instanceof DataSourceInspection.Check check && !check.reachable()) {
            return StringUtils.hasText(check.message()) ? check.message() : "数据源连接检测失败";
        }
        if (data instanceof FlinkClusterCheckResponse check && !check.isClusterReachable()) {
            return StringUtils.hasText(check.getFailureReason()) ? check.getFailureReason() : "Flink 运行时不可达";
        }
        if (data instanceof JobImportValidationResponse validation && !validation.isValid()) {
            return "作业导入校验未通过";
        }
        if (data instanceof SchedulerValidationResponse validation && Boolean.FALSE.equals(validation.getValid())) {
            return "工作流校验未通过";
        }
        if (data instanceof FlinkSqlValidateResponse validation && Boolean.FALSE.equals(validation.getValid())) {
            return StringUtils.hasText(validation.getMessage()) ? validation.getMessage() : "Flink SQL 校验未通过";
        }
        return null;
    }
}
