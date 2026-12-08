package com.rayflow.server.model.enums;

public enum DataSourceEngine {
    MYSQL(3306), SQLSERVER(1433), POSTGRESQL(5432), MONGODB(27017), STARROCKS(9030), DORIS(9030);

    private final int defaultPort;

    DataSourceEngine(int defaultPort) {
        this.defaultPort = defaultPort;
    }

    public int defaultPort() {
        return defaultPort;
    }
}
