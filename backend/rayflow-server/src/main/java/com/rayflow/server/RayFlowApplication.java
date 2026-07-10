package com.rayflow.server;

import org.springframework.boot.SpringApplication;
import org.springframework.boot.autoconfigure.SpringBootApplication;
import org.springframework.boot.context.properties.ConfigurationPropertiesScan;
import org.springframework.context.annotation.ComponentScan;
import org.springframework.scheduling.annotation.EnableScheduling;

/**
 * RayFlow 主启动类
 * Flink/Fluss/Paimon 任务发布管理平台
 */
@SpringBootApplication
@EnableScheduling
@ConfigurationPropertiesScan(basePackages = "com.rayflow.server.config.properties")
@ComponentScan(basePackages = "com.rayflow")
public class RayFlowApplication {

    public static void main(String[] args) {
        SpringApplication.run(RayFlowApplication.class, args);
    }
}
