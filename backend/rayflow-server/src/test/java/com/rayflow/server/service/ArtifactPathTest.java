package com.rayflow.server.service;

import org.junit.jupiter.api.Test;

import static org.junit.jupiter.api.Assertions.assertEquals;

class ArtifactPathTest {
    @Test
    void preservesExistingArtifactSegmentRules() {
        assertEquals("unknown", ArtifactPath.sanitizeSegment(null));
        assertEquals("unknown", ArtifactPath.sanitizeSegment(" \t "));
        assertEquals("Team_A-1.2", ArtifactPath.sanitizeSegment(" Team_A-1.2 "));
        assertEquals("job-a---", ArtifactPath.sanitizeSegment("job/a 中文"));
    }
}
