package com.rayflow.server.service.submit;

import com.rayflow.server.model.entity.FlinkCluster;
import com.rayflow.server.model.entity.FlinkJob;

/**
 * Flink 作业提交器接口
 */
public interface FlinkJobSubmitter {

    /**
     * 提交作业并返回运行态跟踪结果
     * @param job 作业信息
     * @param cluster 目标运行时
     * @return 运行态跟踪结果
     */
    FlinkJobSubmissionResult submit(FlinkJob job, FlinkCluster cluster);
}
