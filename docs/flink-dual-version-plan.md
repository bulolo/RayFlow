# Flink 双版本线方案（归档）

本文记录 1.3.7 之前对 Flink 2.2.x / 2.3.x 双版本线的早期讨论。早期方案中的本地下载命令、`custom-lib` 挂载和“尚未实施”结论均已失效，不应作为操作说明。

当前实现以 [Flink 依赖管理说明](flink-dependency-management.md) 为准：平台管理员在网页中准备并发布 S3 依赖清单；内置 Flink 启动时校验并安装该清单。Flink 2.2.1 已提供完整运行时清单，Flink 2.3.0 因 Paimon、Kafka、CDC 的官方配套未完整确认，暂不支持完整运行组合。

版本线仍按 `2.2.x` / `2.3.x` 管理；新增 patch 版本必须经过运行时、SQL Runner、Paimon、Connector 和状态恢复验证后，才可登记为可用版本。
