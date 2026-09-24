package com.rayflow.server.model;

import com.rayflow.server.model.request.job.JobRequest;
import jakarta.validation.Validation;
import org.junit.jupiter.api.Test;

import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertTrue;

class JobRequestValidationTest {
    @Test
    void requiresMetadataOnlyForCreationAndPreservesDefaultConstraints() {
        try (var factory = Validation.buildDefaultValidatorFactory()) {
            var validator = factory.getValidator();
            var request = new JobRequest();
            assertFalse(validator.validateProperty(request, "description", JobRequest.Create.class).isEmpty());
            assertFalse(validator.validateProperty(request, "jobTags", JobRequest.Create.class).isEmpty());
            assertFalse(validator.validateProperty(request, "jobName", JobRequest.Create.class).isEmpty());
            assertTrue(validator.validateProperty(request, "description").isEmpty());
            assertTrue(validator.validateProperty(request, "jobTags").isEmpty());

            request.setDescription("测试作业");
            request.setJobTags(" , ， \n");
            assertTrue(validator.validateProperty(request, "description", JobRequest.Create.class).isEmpty());
            assertFalse(validator.validateProperty(request, "jobTags", JobRequest.Create.class).isEmpty());
            request.setJobTags("batch,paimon");
            assertTrue(validator.validateProperty(request, "jobTags", JobRequest.Create.class).isEmpty());
        }
    }
}
