package com.rayflow.server.exception;

import com.rayflow.server.security.AuditLogRequestContext;
import org.junit.jupiter.api.Test;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.setup.MockMvcBuilders;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RestController;
import org.springframework.web.context.request.async.DeferredResult;

import java.io.IOException;

import static org.junit.jupiter.api.Assertions.assertNull;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.asyncDispatch;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.content;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.request;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

class GlobalExceptionHandlerTest {
    @Test
    void skipsWritingAnErrorBodyAfterAnAsyncClientDisconnect() throws Exception {
        var response = mvcWithAsyncFailure(new IOException("Broken pipe"));
        var initialRequest = response.perform(get("/async")).andExpect(request().asyncStarted()).andReturn();
        initialRequest.getResponse().flushBuffer();

        response.perform(asyncDispatch(initialRequest))
                .andExpect(status().isOk())
                .andExpect(content().string(""))
                .andExpect(result -> assertNull(result.getRequest().getAttribute(AuditLogRequestContext.FAILURE_REASON_ATTRIBUTE)));
    }

    @Test
    void retainsTheServerErrorResponseWhenTheAsyncResponseHasNotStarted() throws Exception {
        var response = mvcWithAsyncFailure(new IOException("Broken pipe"));
        var initialRequest = response.perform(get("/async")).andExpect(request().asyncStarted()).andReturn();

        response.perform(asyncDispatch(initialRequest))
                .andExpect(status().isInternalServerError())
                .andExpect(jsonPath("$.msg").value("服务器内部错误"));
    }

    private static MockMvc mvcWithAsyncFailure(IOException failure) {
        return MockMvcBuilders.standaloneSetup(new AsyncController(failure))
                .setControllerAdvice(new GlobalExceptionHandler())
                .build();
    }

    @RestController
    private record AsyncController(IOException failure) {
        @GetMapping("/async")
        DeferredResult<Void> get() {
            var result = new DeferredResult<Void>();
            result.setErrorResult(failure);
            return result;
        }
    }
}
