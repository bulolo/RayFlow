# Flink DataStream / Java 无限级批次来源展开方案

## 1. 适用范围

当前 `wms-lot-origin-allocation-rayflow.sql` 使用最多 10 层 CTE。
如果业务需要超过十层、一直展开到没有新批次，应评估独立的 Flink DataStream/Java 作业。
Flink SQL 不支持 `WITH RECURSIVE`，因此不能通过 SQL 配置直接实现无限级递归。

本方案不修改现有 `dwm_wms_lot_change`，最终仍写入：

```text
dws_wms_lot_origin_allocation
```

## 2. 已确认的运行版本

按 RayFlow 当前运行时清单和 Maven 父 POM，作业应优先使用以下版本，不要另起一套
Flink/Paimon 版本矩阵：

| 组件 | 版本 | 用途 |
|---|---|---|
| Flink | `2.2.1` | DataStream Runtime、批处理执行 |
| Java | `17` | RayFlow 当前 Maven 编译目标 |
| Paimon | `1.4.2` | Paimon 表读写 |
| Paimon Flink Adapter | `org.apache.paimon:paimon-flink-2.2:1.4.2` | Flink 2.2 DataStream/Table 集成 |
| Paimon S3 | `org.apache.paimon:paimon-s3:1.4.2` | 访问当前 S3/RustFS Warehouse |

对应依据：

- `backend/rayflow-server/src/main/resources/flink-runtime-manifest.properties`
- `backend/pom.xml` 的 `flink.version`、`paimon.version`
- RayFlow 内置运行时已经按上述版本准备 Paimon 依赖。

因此该作业应绑定 Flink `2.2.x` 的运行时，不能把 `paimon-flink-2.2` 与 Flink
`2.3.x` 混用。Flink 和 Paimon 相关依赖建议使用 `provided`，由 RayFlow/Flink
运行时提供，作业 JAR 只打包业务代码，避免重复加载 Flink/Paimon 类库。

## 3. 核心算法

```text
读取所有直接批次变化边
  ↓
初始化采购根批次 frontier（depth = 0）
  ↓
按 parent_lot_instance_id 匹配下一跳边
  ↓
生成当前层归属记录和下一轮 frontier
  ↓
去重、环路检测、写入结果
  ↓
下一轮 frontier 为空时结束
```

这里的“无限级”是指不预设业务层数，而是一直处理到没有新增关系；仍必须保留
最大深度保护，避免脏数据形成无限环路。

## 4. 推荐作业结构

```java
public final class WmsLotOriginAllocationJob {

    private static final int SAFETY_MAX_DEPTH = 1000;

    public static void main(String[] args) throws Exception {
        // 1. 创建 Batch Runtime 和 Paimon source/sink。
        // 2. 读取 dwm_wms_lot_change：
        //    - PURCHASE_RECEIPT 作为根；
        //    - is_lineage_edge = TRUE 作为直接变化边。
        // 3. 按 parent_lot_instance_id 建立可查询的边索引。
        // 4. 以采购根批次初始化 frontier。
        // 5. 反复执行 expand(frontier, edges)，直到 frontier 为空。
        // 6. 将结果按 (current_lot_instance_id, origin_lot_instance_id)
        //    幂等写入 dws_wms_lot_origin_allocation。
    }
}
```

实际代码应使用项目当前锁定的 Flink/Paimon 依赖版本实现 source 和 sink；本文件
只固定业务算法，不绑定某个版本的 Connector API。

## 5. 每轮展开规则

每个 frontier 记录至少包含：

```text
root_lot_raw
current_lot_instance_id
origin_lot_instance_id
path
depth
visited_ids
root_factory
root_warehouse
purchase_receipt_change_id
```

匹配条件：

```text
edge.parent_lot_instance_id = frontier.current_lot_instance_id
AND edge.is_lineage_edge = TRUE
```

生成结果时：

- `source_lot_raw = edge.source_lot_raw`；
- `target_lot_raw = edge.target_lot_raw`；
- `depth = frontier.depth + 1`；
- `event_time = edge.event_time`；
- `source_change_id = edge.change_id`；
- `path = frontier.path || ' → ' || edge.target_lot_raw`；
- `origin_lot_instance_id` 始终保留根批次实例键。

## 6. 环路和重复数据

每条 frontier 保留已访问实例键集合：

```text
visited_ids = {根实例键, ... 当前路径实例键}
```

当下一跳 `child_lot_instance_id` 已存在于 `visited_ids` 时，不再生成该路径，
并记录一条作业告警或计数指标。建议同时设置：

```text
SAFETY_MAX_DEPTH = 1000
```

结果写入必须使用幂等键：

```text
(current_lot_instance_id, origin_lot_instance_id)
```

如果同一根批次到当前批次存在多条路径，需要预先确定业务规则：保留全部路径，
或者按最短深度、最早 `event_time`、最小 `change_id` 选一条。不能无规则覆盖。

## 7. 作业终止与恢复

每轮至少输出以下指标：

```text
round_depth
frontier_count
new_result_count
cycle_count
max_depth_count
```

当 `frontier_count = 0` 时，作业正常结束。当达到 `SAFETY_MAX_DEPTH` 时，作业
应失败或进入人工评估，不应静默截断。

生产实现建议保存作业运行批次和轮次状态，支持失败重启时从最近一次已提交的
frontier 恢复；结果表写入使用 Paimon 主键幂等更新，避免重试产生重复结果。

## 8. JAR 工程依赖建议

DataStream 作业至少需要以下依赖；版本统一继承 RayFlow 当前版本属性：

```xml
<dependency>
  <groupId>org.apache.flink</groupId>
  <artifactId>flink-streaming-java</artifactId>
  <version>2.2.1</version>
  <scope>provided</scope>
</dependency>
<dependency>
  <groupId>org.apache.paimon</groupId>
  <artifactId>paimon-flink-2.2</artifactId>
  <version>1.4.2</version>
  <scope>provided</scope>
</dependency>
<dependency>
  <groupId>org.apache.paimon</groupId>
  <artifactId>paimon-s3</artifactId>
  <version>1.4.2</version>
  <scope>provided</scope>
</dependency>
```

作业发布时需要提供：主类、JAR 地址、Flink 运行时和 Paimon 依赖配置。该文件
当前是可落地的作业设计，不伪造一个无法在项目依赖中编译的 Connector API；真正
编码时应先用上述版本确认 Paimon Source/Sink API，再补充 Maven 工程和测试。

## 9. 与现有方案的关系

| 方案 | 层级 | 输出位置 | 适用场景 |
|---|---:|---|---|
| Flink SQL | 最多 10 层 | Paimon | 当前方案 |
| StarRocks 4.1 Recursive CTE + MV | 直到无新增，带安全上限 | StarRocks MV | 查询和 StarRocks 侧持久化 |
| Flink DataStream / Java | 直到无新增，带安全上限 | Paimon | 需要生产级无限级计算和统一数仓结果 |
