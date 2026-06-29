package com.rayflow.server;

import org.springframework.boot.SpringApplication;
import org.springframework.boot.autoconfigure.SpringBootApplication;
import org.springframework.context.annotation.ComponentScan;

/**
 * RayFlow 主启动类
 * Flink/Fluss/Paimon 任务发布管理平台
 */
@SpringBootApplication
@ComponentScan(basePackages = "com.rayflow")
public class RayFlowApplication {

    public static void main(String[] args) {
        SpringApplication.run(RayFlowApplication.class, args);
        System.out.println("""
            
             ____              _____ _               
            |  _ \\ __ _ _   _ |  ___| | _____      __
            | |_) / _` | | | || |_  | |/ _ \\ \\ /\\ / /
            |  _ < (_| | |_| ||  _| | | (_) \\ V  V / 
            |_| \\_\\__,_|\\__, ||_|   |_|\\___/ \\_/\\_/  
                        |___/                         
            
            🐟 RayFlow Server started successfully!
            📖 API Docs: http://localhost:3000/doc.html
            """);
    }
}
