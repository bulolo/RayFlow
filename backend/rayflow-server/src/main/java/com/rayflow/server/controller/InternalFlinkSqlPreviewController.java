package com.rayflow.server.controller;

import com.rayflow.common.result.R;
import com.rayflow.server.model.response.flink.FlinkSqlPreviewResponse;
import com.rayflow.server.service.FlinkSqlPreviewResultStore;
import com.rayflow.server.service.PreviewCallbackTokenProvider;
import io.swagger.v3.oas.annotations.Hidden;
import lombok.RequiredArgsConstructor;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestHeader;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

@RestController
@Hidden
@RequestMapping("/internal/flink/sql-preview-results")
@RequiredArgsConstructor
public class InternalFlinkSqlPreviewController {
    private static final String TOKEN_HEADER = "X-RayFlow-Preview-Token";
    private final FlinkSqlPreviewResultStore resultStore;
    private final PreviewCallbackTokenProvider tokenProvider;

    @PostMapping("/{previewId}")
    public ResponseEntity<R<Void>> update(
            @PathVariable String previewId,
            @RequestHeader(name = TOKEN_HEADER, required = false) String token,
            @RequestBody FlinkSqlPreviewResponse result) {
        if (!tokenProvider.token().equals(token)) {
            return ResponseEntity.status(HttpStatus.FORBIDDEN)
                    .body(R.fail(HttpStatus.FORBIDDEN.value(), "preview callback token invalid"));
        }
        resultStore.update(previewId, result);
        return ResponseEntity.ok(R.ok());
    }
}
