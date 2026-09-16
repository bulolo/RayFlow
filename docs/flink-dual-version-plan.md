# Flink 双版本运行计划

## 目标

当 Flink 2.3.0 的 Paimon、Kafka 和 CDC 配套完成验证后，平台允许不同作业同时选择 Flink 2.2.x 或 2.3.x。版本是运行时属性，不由 SQL 内容、JAR 名称或全局默认值推断。

## 运行时边界

| 模式 | 双版本策略 |
| --- | --- |
| 内置 Standalone | 保持单一默认版本，用于体验、Paimon 浏览和轻量 SQL；不作为双版本正式运行模型。 |
| Kubernetes Session | 每条版本线各建一个 Session 运行时，分别拥有镜像、Deployment、SQL Gateway、资源配额和依赖目录。 |
| Kubernetes Application | 每个作业按所选版本使用对应镜像和依赖，适合更强的作业隔离。 |
| 外部运行时 | 以登记的运行时版本为准，平台只向匹配版本提交作业。 |

作业保存目标运行时 ID。Flink 2.2.x 与 2.3.x 的作业不能共享同一个 Session，也不能复用彼此的 Connector、Paimon 或运行时 JAR。

## 启用条件

一条版本线只有同时满足以下条件才能从“规划”变为“可用”：

1. Flink 镜像、SQL Runner 和作业提交链路已按该精确版本构建并验证。
2. Paimon、Kafka、CDC 和存储依赖已确认官方配套，并形成独立的运行时清单或镜像。
3. 新建 Session、SQL Gateway、Application 作业及状态恢复均已完成集成验证。
4. 版本支持页、依赖管理页和作业创建页使用相同的可用状态。

## 当前状态

- Flink 2.2.1：当前完整运行时基线。
- Flink 2.3.0：Paimon、Kafka、CDC 的完整组合尚未满足启用条件，不能创建为可用运行时。

具体依赖依据见[版本支持调研](flink-version-support-research.md)，内置 Standalone 的依赖发布流程见[文档站说明](../frontend/docs/docs/guide/flink-standalone-jars.md)。
