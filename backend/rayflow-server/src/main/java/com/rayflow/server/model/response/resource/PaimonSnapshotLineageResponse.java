package com.rayflow.server.model.response.resource;

import lombok.AllArgsConstructor;
import lombok.Builder;
import lombok.Data;
import lombok.NoArgsConstructor;

import java.util.List;

@Data
@Builder
@NoArgsConstructor
@AllArgsConstructor
public class PaimonSnapshotLineageResponse {
    private String databaseName;
    private String tableName;
    private Long snapshotId;
    private Long deltaRecordCount;
    private Long changelogRecordCount;
    private Integer manifestCount;
    private Integer dataFileCount;
    private List<ManifestListNode> manifestLists;

    @Data
    @Builder
    @NoArgsConstructor
    @AllArgsConstructor
    public static class ManifestListNode {
        private String type;
        private String label;
        private String fileName;
        private Long fileSize;
        private Integer manifestCount;
        private Integer dataFileCount;
        private List<ManifestNode> manifests;
    }

    @Data
    @Builder
    @NoArgsConstructor
    @AllArgsConstructor
    public static class ManifestNode {
        private String fileName;
        private Long fileSize;
        private Long addedFiles;
        private Long deletedFiles;
        private List<DataFileNode> dataFiles;
    }

    @Data
    @Builder
    @NoArgsConstructor
    @AllArgsConstructor
    public static class DataFileNode {
        private String kind;
        private String partition;
        private Integer bucket;
        private Integer level;
        private String fileName;
        private String filePath;
        private Long fileSize;
        private Long rowCount;
        private Long schemaId;
        private Long minSequenceNumber;
        private Long maxSequenceNumber;
        private String externalPath;
        private List<String> extraFiles;
    }
}
