package com.rayflow.server.model.response.resource;

import com.rayflow.server.model.entity.JobTemplate;
import lombok.Builder;
import lombok.Data;

import java.time.LocalDateTime;

@io.swagger.v3.oas.annotations.media.Schema(name = "JobTemplateResponse")
@Data
@Builder
public class JobTemplateResponse {

    private Long id;
    private String jobType;
    private String templateName;
    private String templateCategory;
    private String description;
    private String jobTags;
    private String content;
    private String mainClass;
    private String udfFunctionName;
    private Integer sortOrder;
    private String status;
    private LocalDateTime createdAt;
    private LocalDateTime updatedAt;

    public static JobTemplateResponse from(JobTemplate template) {
        return JobTemplateResponse.builder()
                .id(template.getId())
                .jobType(template.getJobType())
                .templateName(template.getTemplateName())
                .templateCategory(template.getTemplateCategory())
                .description(template.getDescription())
                .jobTags(template.getJobTags())
                .content(template.getContent())
                .mainClass(template.getMainClass())
                .udfFunctionName(template.getUdfFunctionName())
                .sortOrder(template.getSortOrder())
                .status(template.getStatus())
                .createdAt(template.getCreatedAt())
                .updatedAt(template.getUpdatedAt())
                .build();
    }
}
