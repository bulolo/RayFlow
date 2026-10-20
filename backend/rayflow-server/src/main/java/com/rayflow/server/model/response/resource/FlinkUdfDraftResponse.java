package com.rayflow.server.model.response.resource;

import com.rayflow.server.model.entity.FlinkUdfDraft;
import lombok.Builder;
import lombok.Data;

import java.time.LocalDateTime;

@Data
@Builder
public class FlinkUdfDraftResponse {
    private Long id;
    private String udfName;
    private String className;
    private String sourceCode;
    private LocalDateTime updatedAt;

    public static FlinkUdfDraftResponse from(FlinkUdfDraft draft) {
        return FlinkUdfDraftResponse.builder().id(draft.getId()).udfName(draft.getUdfName())
                .className(draft.getClassName()).sourceCode(draft.getSourceCode())
                .updatedAt(draft.getUpdatedAt()).build();
    }
}
