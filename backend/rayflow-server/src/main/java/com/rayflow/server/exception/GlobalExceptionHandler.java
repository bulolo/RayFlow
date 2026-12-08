package com.rayflow.server.exception;

import com.rayflow.common.exception.BusinessException;
import com.rayflow.common.result.R;
import com.rayflow.common.result.ResultCode;
import com.rayflow.server.security.AuditLogRequestContext;
import jakarta.servlet.DispatcherType;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import lombok.extern.slf4j.Slf4j;
import org.springframework.dao.DataIntegrityViolationException;
import org.springframework.http.HttpStatus;
import org.springframework.http.MediaType;
import org.springframework.http.ResponseEntity;
import org.springframework.http.converter.HttpMessageNotReadableException;
import org.springframework.validation.BindException;
import org.springframework.web.HttpRequestMethodNotSupportedException;
import org.springframework.web.bind.MethodArgumentNotValidException;
import org.springframework.web.bind.ServletRequestBindingException;
import org.springframework.web.bind.annotation.ExceptionHandler;
import org.springframework.web.bind.annotation.ResponseStatus;
import org.springframework.web.bind.annotation.RestControllerAdvice;
import org.springframework.web.context.request.async.AsyncRequestNotUsableException;
import org.springframework.web.method.annotation.HandlerMethodValidationException;
import org.springframework.web.method.annotation.MethodArgumentTypeMismatchException;
import org.springframework.web.servlet.resource.NoResourceFoundException;
import org.springframework.web.util.DisconnectedClientHelper;

/**
 * 全局异常处理
 */
@Slf4j
@RestControllerAdvice
public class GlobalExceptionHandler {

    @ExceptionHandler(BusinessException.class)
    public ResponseEntity<R<Void>> handleBusinessException(BusinessException e, HttpServletRequest request) {
        log.warn("Business exception: {}", e.getMessage());
        HttpStatus status = HttpStatus.valueOf(e.getHttpStatus());
        setAuditFailure(request, e.getMessage());
        ResponseEntity.BodyBuilder response = ResponseEntity.status(status).contentType(MediaType.APPLICATION_JSON);
        if (e instanceof JobSubmissionException submission && submission.getExecutionId() != null) {
            response.header(JobSubmissionException.EXECUTION_ID_HEADER, submission.getExecutionId().toString());
        }
        return response.body(R.fail(e.getCode(), e.getMessage()));
    }

    @ExceptionHandler(MethodArgumentNotValidException.class)
    @ResponseStatus(HttpStatus.BAD_REQUEST)
    public R<Void> handleValidationException(MethodArgumentNotValidException e, HttpServletRequest request) {
        String message = e.getBindingResult().getFieldErrors().stream()
                .map(error -> error.getField() + ": " + error.getDefaultMessage())
                .reduce((a, b) -> a + "; " + b)
                .orElse("参数校验失败");
        setAuditFailure(request, message);
        return R.fail(ResultCode.BAD_REQUEST.getCode(), message);
    }

    @ExceptionHandler(BindException.class)
    @ResponseStatus(HttpStatus.BAD_REQUEST)
    public R<Void> handleBindException(BindException e, HttpServletRequest request) {
        String message = e.getFieldErrors().stream()
                .map(error -> error.getField() + ": " + error.getDefaultMessage())
                .reduce((a, b) -> a + "; " + b)
                .orElse("参数绑定失败");
        setAuditFailure(request, message);
        return R.fail(ResultCode.BAD_REQUEST.getCode(), message);
    }

    @ExceptionHandler(HandlerMethodValidationException.class)
    @ResponseStatus(HttpStatus.BAD_REQUEST)
    public R<Void> handleHandlerMethodValidationException(HandlerMethodValidationException e,
                                                           HttpServletRequest request) {
        setAuditFailure(request, "请求参数校验失败");
        return R.fail(ResultCode.BAD_REQUEST.getCode(), "请求参数校验失败");
    }

    @ExceptionHandler(HttpMessageNotReadableException.class)
    @ResponseStatus(HttpStatus.BAD_REQUEST)
    public R<Void> handleUnreadableRequestBody(HttpServletRequest request) {
        String message = "请求体缺失或格式不正确";
        setAuditFailure(request, message);
        return R.fail(ResultCode.BAD_REQUEST.getCode(), message);
    }

    @ExceptionHandler({MethodArgumentTypeMismatchException.class, ServletRequestBindingException.class})
    @ResponseStatus(HttpStatus.BAD_REQUEST)
    public R<Void> handleRequestBindingFailure(HttpServletRequest request) {
        String message = "请求参数缺失或格式不正确";
        setAuditFailure(request, message);
        return R.fail(ResultCode.BAD_REQUEST.getCode(), message);
    }

    @ExceptionHandler(DataIntegrityViolationException.class)
    @ResponseStatus(HttpStatus.BAD_REQUEST)
    public R<Void> handleDataIntegrityViolation(DataIntegrityViolationException e, HttpServletRequest request) {
        log.warn("Data integrity violation: {}", e.getMostSpecificCause().getMessage());
        setAuditFailure(request, "数据约束校验失败");
        return R.fail(ResultCode.BAD_REQUEST.getCode(), "数据约束校验失败");
    }

    @ExceptionHandler(NoResourceFoundException.class)
    @ResponseStatus(HttpStatus.NOT_FOUND)
    public R<Void> handleNoResourceFound(NoResourceFoundException e, HttpServletRequest request) {
        setAuditFailure(request, "资源不存在");
        return R.fail(ResultCode.NOT_FOUND.getCode(), "资源不存在");
    }

    @ExceptionHandler(HttpRequestMethodNotSupportedException.class)
    @ResponseStatus(HttpStatus.METHOD_NOT_ALLOWED)
    public R<Void> handleMethodNotSupported(HttpRequestMethodNotSupportedException e, HttpServletRequest request) {
        setAuditFailure(request, "请求方法不支持：" + e.getMethod());
        return R.fail(ResultCode.BAD_REQUEST.getCode(), "请求方法不支持：" + e.getMethod());
    }

    @ExceptionHandler(AsyncRequestNotUsableException.class)
    public void handleAsyncRequestNotUsable(AsyncRequestNotUsableException e) {
        log.debug("Client connection closed before response was written: {}", e.getMessage());
    }

    @ExceptionHandler(Exception.class)
    public ResponseEntity<R<Void>> handleException(Exception e, HttpServletRequest request,
                                                   HttpServletResponse response) {
        if (request.getDispatcherType() == DispatcherType.ASYNC
                && response.isCommitted()
                && DisconnectedClientHelper.isClientDisconnectedException(e)) {
            log.debug("Client disconnected during async response: {}", e.getMessage());
            return null;
        }
        log.error("Unexpected exception", e);
        setAuditFailure(request, "服务器内部错误");
        return ResponseEntity.internalServerError().body(R.fail(ResultCode.INTERNAL_ERROR.getCode(), "服务器内部错误"));
    }

    private static void setAuditFailure(HttpServletRequest request, String reason) {
        request.setAttribute(AuditLogRequestContext.FAILURE_REASON_ATTRIBUTE, reason);
    }
}
