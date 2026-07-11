package com.rayflow.server.model.response.resource;

import com.rayflow.server.model.entity.FlinkJobTemplate;
import lombok.Builder;
import lombok.Data;

import java.time.LocalDateTime;

@Data
@Builder
public class FlinkJobTemplateResponse {

    private Long id;
    private String templateName;
    private String templateCategory;
    private String description;
    private String jobTags;
    private String content;
    private Integer sortOrder;
    private String status;
    private LocalDateTime createdAt;
    private LocalDateTime updatedAt;

    public static FlinkJobTemplateResponse from(FlinkJobTemplate template) {
        return FlinkJobTemplateResponse.builder()
                .id(template.getId())
                .templateName(template.getTemplateName())
                .templateCategory(template.getTemplateCategory())
                .description(template.getDescription())
                .jobTags(template.getJobTags())
                .content(template.getContent())
                .sortOrder(template.getSortOrder())
                .status(template.getStatus())
                .createdAt(template.getCreatedAt())
                .updatedAt(template.getUpdatedAt())
                .build();
    }
}
