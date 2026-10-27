# Paimon 写入瓶颈调查与新主机 + 2 块 SSD + RustFS 方案

## 1. 目标与结论

为 Flink/Paimon 增加一台专用对象存储主机，先安装两块 SSD 并部署 RustFS；将 Paimon 使用的 MinIO S3 endpoint 从 `192.168.103.162:9010` 切换到新 RustFS endpoint。磁盘扩容按“新增 RustFS 存储池”规划，不能把现有存储池当作可在线加盘的 RAID 卷。

此方案的主要目标是**让 Paimon 对象 IO 离开旧主机 `/mnt/data` 的共享 NVMe**。已观测到旧盘忙碌度高，MinIO 进程是采样窗口内主要可见 IO 进程。新主机和新盘有机会降低存储等待，但不会自动减少 Paimon 的小文件数量或 S3 请求数，切换后仍需通过同一 Flink 作业压测确认端到端收益。

## 2. 现状证据

| 项目 | 当前观测 |
| --- | --- |
| Paimon endpoint | MinIO：`192.168.103.162:9010` |
| MinIO 数据路径 | `/mnt/data/minio-data/data` |
| 底层设备 | 单块 NVMe：`/dev/nvme1n1`，挂载 `/mnt/data` |
| `/mnt/data` 同盘数据 | `nfs-data` 约 1.8 TB、`nfs` 约 192 GB，以及 MinIO 数据 |
| 最新设备采样 | 15 个 1 秒样本中 `%util` 约 79.9%–99.5%，`w_await` 约 3.7–20.5 ms；设备写入约 0.7–16.2 MB/s |
| 最新进程 IO 采样 | MinIO 平均读约 0.98 MB/s、写约 2.4 MB/s；NFS 线程合计写约 0.22 MB/s |
| MinIO `lakedata` bucket | 529,054 个对象，约 77.48 GB；平均对象约 146 KB |
| `lakedata` 对象大小 | 约 84% 小于 1 MB；约 46% 小于 64 KB；约 16% 小于 1 KB |
| MinIO API 15 秒窗口 | GET +32,087、HEAD +6,202、LIST +1,765、PUT +421；HEAD 4xx +1,106；均为实例全局请求数，并非单表指标 |

这些数据支持“小对象多、对象请求频繁、旧盘繁忙”的判断。最新采样约在 17:02:12–17:02:28；15 秒内 MinIO 全局约有 28 次 PUT/s、2,139 次 GET/s、414 次 HEAD/s 和 118 次 LIST/s。同一主机的 NVMe 大部分时间忙碌，写延迟明显高于读延迟。设备吞吐没有持续达到顺序带宽极限，更像是随机/小 IO 与对象元数据请求下的延迟或 IOPS 压力。

MinIO 自启动以来的 PUT 请求 TTFB 累计分布中，约 75% 在 50 ms 内返回，约 91% 在 100 ms 内，约 99.6% 在 250 ms 内。该数据为实例级历史统计，混有其他 bucket，也不等于 Flink checkpoint/commit 的端到端时间；它说明不能仅凭磁盘 `%util` 就断言每个 PUT 都非常慢。

但 MinIO 还承载 `starrocks` 等 bucket，API 请求计数是实例全局的，不能直接认定这些请求都来自 Paimon。当前 NFS 写入约 0.22 MB/s，远低于 MinIO 进程观测到的写入；因此 NFS 共盘是额外竞争条件，但现有采样不支持它是主要实时写入者。`lakedata` 的 bucket 级对象统计证明对象小且多，但包含历史对象/元数据，不能代替 Paimon 单表 live-file 统计。

### 当前瓶颈判断

- **已确认：** Paimon 指向 MinIO；MinIO 数据位于单块繁忙 NVMe；S3 请求频率高；`lakedata` 小对象很多。
- **最可能：** 对象数量和高 API 请求率会放大 MinIO 的数据及元数据 IO；单盘忙碌和写等待是可能的存储侧瓶颈。新主机专供 Paimon 可以隔离当前 MinIO 中其他 bucket 的流量及旧盘上的其他负载。
- **尚未确认：** 不能仅凭全局 MinIO 指标把请求归到 Paimon writer，也没有本次 Flink 的 checkpoint/backpressure 或 `$files` 结果。历史 PUT TTFB 多数较低，但它不能反映整次 Paimon checkpoint/commit 的耗时。因此“小文件高频 IO 是 Paimon 写慢的唯一原因”尚未证实；Flink writer/compaction、其他 bucket 流量和 checkpoint 配置也可能贡献负载。
- **对新主机方案的含义：** 新 RustFS 专供 Paimon、旧 MinIO 继续承载其他 bucket 流量，可把 Paimon 的对象请求和物理盘负载隔离。它是针对已观察到的共享存储路径的合理方案，但写入收益必须以 checkpoint/commit 对照为准；Paimon 自身的高文件数和请求量仍需治理。

## 3. 目标架构

```mermaid
flowchart LR
    subgraph COMPUTE["Flink 集群"]
        JM["JobManager\n提交与 checkpoint 协调"]
        TM["TaskManager 并行任务\nPaimon Source / Sink"]
        JM --> TM
    end

    subgraph NET["存储网：优先 10GbE 或更高"]
        API["S3 API\n新 RustFS endpoint :9000"]
    end

    subgraph STORE["新增专用对象存储主机"]
        RF["RustFS\n只承载 Paimon 湖存储"]
        POOL["RustFS 存储池\n独立 SSD / XFS 数据路径"]
        ADMIN["RustFS Console :9001\n仅管理网开放"]
        RF --> POOL
        ADMIN -. 管理 .-> RF
    end

    TM -->|"S3：数据文件、manifest、snapshot"| API
    API --> RF
```

RustFS 与 Flink 建议位于同一低延迟、高带宽网络。新存储主机只承载 RustFS 及必要监控，避免再把 Kafka、NFS、数据库等 IO 密集型服务放在同一组数据盘上。

## 4. 两块 SSD 起步与后续扩容

### 设计原则

采用 **JBOD（每块 SSD 独立分区、独立 XFS 挂载）+ RustFS 管理的数据路径**，不把两块盘合并成 RAID0。这样新增磁盘时不会先遇到 RAID 卷扩容/重建问题，也符合 RustFS 对直接使用独立磁盘路径的建议。每块盘使用稳定挂载点，例如 `/srv/rustfs/pool0/disk0`、`/srv/rustfs/pool0/disk1`；所有盘独占 RustFS，不放 NFS、Kafka 或其他服务数据。

### 扩容语义与重要限制

RustFS 当前的扩容方式是**新增存储池**：已有 pool 不能原地增加磁盘；新 pool 至少需要两个盘路径，并且必须满足所用 RustFS 版本认可的纠删码/set 布局。新增 pool 后需把完整的新 pool 配置追加到所有节点的启动参数并按版本要求重启/验证。新写入会被分配到可用 pool；旧对象仍留在原 pool，需要显式 rebalance 才会搬迁，rebalance 会消耗磁盘和网络 IO。[RustFS 集群生命周期与扩容说明](https://github.com/rustfs/rustfs/blob/main/docs/operations/cluster-lifecycle-operations.md)

因此，“未来可扩容”在这里指**可通过加盘路径组成新 pool 扩展 RustFS 容量与写入承载**，不是给原 pool 热插盘后自动扩大，也不承诺旧对象自动均衡。保持每次扩容至少两块同规格 SSD，预留机箱槽位、PCIe 通道、电源和散热；按需扩容时应安排维护窗口，先确认 pool 布局兼容、备份和 rebalance 影响。

### 两盘读写结论和容量影响

**明确结论：两块盘组成一个 RustFS 双盘 erasure set 后，Paimon 的对象写入会在两盘上写分片，因此两盘都会承载写 IO。**RustFS 的实现允许 erasure set 宽度为 2；官方 EC 配置说明 2 盘自动使用 `EC:1`，即 1 个数据分片 + 1 个校验分片。单个对象的两个分片分别落在 set 的两块盘上。[RustFS erasure coding 实现说明](https://github.com/rustfs/rustfs/blob/main/docs/architecture/erasure-coding.md) · [RustFS EC 配置说明](https://github.com/rustfs/docs.rustfs.com/blob/main/content/en/installation/requirement/ec-configuration.md)

读取方面，双盘 EC:1 只需一个数据分片即可完成读取，所以**不能保证每次单对象读取都同时读两盘**；但对象分片位置会分布到两盘，整体多对象/并发读会利用两盘。读负载的实际均衡程度受 RustFS 调度、对象访问热度及 Paimon 文件分布影响，应通过两盘各自的 `iostat` 及同一 Flink 作业验证。

两盘自动 EC:1 的理论原始容量利用率约 50%（还需扣除文件系统、元数据和运行余量）。该布局提供单盘分片冗余；虽然本次方案不以单盘故障保护为目标，但 RustFS 自动 parity 会按双盘 set 采用 EC:1。不要为追求容量或性能擅自将 parity 设为 0；若要改变 parity，需评估版本支持、对象耐久性与容量后单独验证。

RustFS SNMD 安装页的示例使用四盘，但当前 EC 配置与实现资料明确支持 2–16 盘的 set，双盘 EC:1 有效。部署时固定 RustFS 版本，并在上线检查中核对实际 pool/set 宽度为 2、STANDARD parity 为 EC:1、两盘均在线。[RustFS SNMD 安装说明](https://rustfs.org/installation/linux/single-node-multiple-disk)

### 主机和磁盘要求

- Linux 服务器；SSD 接入本机 PCIe/NVMe，优先使用相同规格、相同容量和耐久等级。
- 两块盘独占给 RustFS，分别格式化并挂载为独立 XFS 路径；不使用 NFS/网络块存储或 RAID0 作为 RustFS 数据目录。
- 配置稳定设备标识、开机自动挂载、SMART/温度/错误监控。
- Flink 到新 RustFS 的网络带宽要能承载实际对象请求并发；避免跨拥塞链路。
- 文件系统与 RustFS pool 配置完成后，使用目标 RustFS 版本验证 S3 PUT/GET/LIST、multipart、read-after-write 和 Paimon snapshot 提交流程，并确认两块盘都出现对象数据 IO。

## 5. RustFS 服务部署

选择并固定经验证的 RustFS 镜像版本，不使用 `latest`。创建独立强随机访问密钥，放到受限权限的环境文件或 Secret 管理系统，不要提交到 Git。

Compose 示例：

```yaml
services:
  rustfs:
    image: rustfs/rustfs:<已验证版本>
    container_name: paimon-rustfs
    restart: unless-stopped
    environment:
      RUSTFS_ACCESS_KEY: ${RUSTFS_ACCESS_KEY}
      RUSTFS_SECRET_KEY: ${RUSTFS_SECRET_KEY}
      RUSTFS_CONSOLE_ENABLE: "true"
      # 两盘组成一个 pool/set；按固定版本验证展开格式和实际 pool/set 宽度。
      RUSTFS_VOLUMES: "/data/pool0/disk{0...1}"
    ports:
      - "<存储网IP>:9000:9000"
      - "<管理网IP>:9001:9001"
    volumes:
      - /srv/rustfs/pool0/disk0:/data/pool0/disk0
      - /srv/rustfs/pool0/disk1:/data/pool0/disk1
    stop_grace_period: 1m
```

Docker 容器官方示例使用 `/data` 作为数据路径，S3 API 默认监听 9000，Console 默认监听 9001。容器以 UID `10001` 运行时，挂载目录需要对该 UID 可写；管理 Console 限制在管理网访问。[RustFS Docker 安装说明](https://rustfs.org/installation/docker/)

示例中的两盘展开格式要以固定版本文档/启动验证为准。RustFS 官方 SNMD 示例通过 `RUSTFS_VOLUMES` 配置多盘路径；Compose 镜像的入口和环境变量传递方式也要按选定镜像验证。启动后检查实际 set 宽度及 EC parity，并用两个设备的独立 IO 指标确认写入分片都落盘。正式上线时启用 HTTPS，或由可信内网代理终止 TLS；9000 仅允许 Flink 和必要客户端访问，9001 仅允许管理员访问。

后续加盘时，每次至少增加两个独立 XFS 数据路径，按 RustFS 文档创建新 pool，并在维护窗口将新 pool 追加到 RustFS 配置。启动参数、pool 顺序和旧盘路径必须保持一致；扩容后核验 pool 状态及 S3 读写，再评估是否执行 rebalance。rebalance 前确认备份、容量余量及业务 IO 窗口。

## 6. Paimon endpoint 配置

Paimon 使用 S3 文件系统插件连接兼容 S3 的对象存储。确保 Flink 集群中 `paimon-s3` 插件和 Paimon/Flink 版本匹配。SQL Catalog 配置示例：

```sql
CREATE CATALOG paimon_rustfs WITH (
  'type' = 'paimon',
  'warehouse' = 's3://lakedata/production',
  's3.endpoint' = 'http://<新RustFS存储网IP>:9000',
  's3.access-key' = '<PAIMON_ACCESS_KEY>',
  's3.secret-key' = '<PAIMON_SECRET_KEY>',
  's3.path.style.access' = 'true'
);
```

Paimon 官方 S3 配置使用 `s3.endpoint`、`s3.access-key`、`s3.secret-key`；S3 兼容服务在虚拟主机式寻址不可用时可启用 `s3.path.style.access=true`。具体参数要用当前 Paimon 版本验证。[Apache Paimon S3 文件系统配置](https://paimon.apache.org/docs/1.4/maintenance/filesystems/)

切换时保持 bucket 名和 object key 前缀一致，例如 `s3://lakedata/production/...`。需要更新所有读写端：Flink SQL Gateway/提交配置、JobManager/TaskManager 运行配置、独立查询作业以及其他读取 Paimon 的引擎。

## 7. 对象迁移和切换

不要直接复制 MinIO 后端内部目录。通过 S3 API 或受支持的对象迁移工具复制对象，并校验对象数、总字节数、抽样内容哈希及 Paimon snapshot 可读性。

1. **建立基线：** 记录旧 MinIO 的 Paimon 写入吞吐、checkpoint duration、commit/snapshot 时间、Flink backpressure、S3 请求率，以及旧盘 `%util`、`w_await`、`aqu-sz`。
2. **部署新 RustFS：** 完成 SSD 布局、TLS、凭据、bucket `lakedata` 和 S3 API 连通性检查。
3. **做初次复制：** 可在旧服务继续运行时先复制大部分对象；比较源/目标对象数量和总量，记录差异。
4. **短暂停止 Paimon 写入：** 等待正在进行的 checkpoint/commit 完成，记录最新 snapshot ID。
5. **复制增量并校验：** 同步最后增量对象；确认 Paimon 当前表的 `$files`、`$snapshots` 可查询，抽样读取成功。
6. **切换 endpoint：** 更新所有 Paimon reader/writer 的 endpoint 和新凭据，确认 Warehouse 路径及 bucket key 不变，然后恢复写入。
7. **观察与回滚窗口：** 旧 MinIO 暂时保持只读，不立即删除或清空。如果新服务错误或 Paimon 读写校验失败，暂停新写入并按回滚步骤恢复旧 endpoint；不能让新旧两端同时接受不受控的写入。
8. **确认稳定后再清理：** 完成持续观察、数据校验和备份确认后，再决定旧 bucket 保留策略。

## 8. 性能验证与验收

切换前后保持同一 Flink/Paimon 版本、输入数据、表结构、并行度、bucket/分区布局和 checkpoint 间隔。避免同时调整表参数和存储服务，否则难以区分收益来源。

| 指标 | 旧 MinIO | 新 RustFS | 目标判断 |
| --- | --- | --- | --- |
| 有效写入吞吐（MB/s） | 基线测量 | 对照测量 | 是否提升 |
| Checkpoint duration | 基线测量 | 对照测量 | 是否缩短 |
| Paimon commit/snapshot 可见时间 | 基线测量 | 对照测量 | 是否缩短 |
| Flink backpressure | 基线测量 | 对照测量 | 是否下降 |
| S3 PUT/HEAD/LIST/GET 计数与延迟 | 基线测量 | 对照测量 | 请求形态是否相同、延迟是否改善 |
| 磁盘 `%util`、`w_await`、队列 | 旧 NVMe 采样 | 新设备采样 | 是否消除旧盘等待 |
| 网络吞吐/RTT | 基线测量 | 对照测量 | 是否成为新瓶颈 |

推荐使用 `iostat -dx 1 60 <设备>` 和 `pidstat -d 1 60` 同步记录主机指标；同时收集 Flink checkpoint 和 MinIO/RustFS Prometheus 指标。若新端点降低 IO 等待但 Paimon commit 时间没有改善，下一步应针对小文件、bucket/分区数量、checkpoint 间隔及 compaction 诊断，不应继续盲目扩盘。

通过 Paimon `$files` 查看单表当前 snapshot 的 live file 大小：

```sql
SELECT
  CASE
    WHEN file_size_in_bytes < 64 * 1024 THEN '<64 KB'
    WHEN file_size_in_bytes < 1024 * 1024 THEN '64 KB–1 MB'
    WHEN file_size_in_bytes < 16 * 1024 * 1024 THEN '1–16 MB'
    ELSE '>=16 MB'
  END AS size_range,
  COUNT(*) AS file_count,
  AVG(file_size_in_bytes) AS avg_file_bytes,
  SUM(file_size_in_bytes) AS total_file_bytes
FROM <catalog>.<database>.<table>$files
GROUP BY
  CASE
    WHEN file_size_in_bytes < 64 * 1024 THEN '<64 KB'
    WHEN file_size_in_bytes < 1024 * 1024 THEN '64 KB–1 MB'
    WHEN file_size_in_bytes < 16 * 1024 * 1024 THEN '1–16 MB'
    ELSE '>=16 MB'
  END
ORDER BY size_range;
```

Paimon 官方建议结合 `$files` 文件分布、snapshot 信息和相同 workload 前后对照诊断小文件；调大 `target-file-size` 本身不能保证低流量 checkpoint 写出大文件。[Paimon Streaming Writes and Small Files](https://paimon.apache.org/docs/master/learn-paimon/small-files/)

## 9. 成功标准

- 所有 Paimon writer 和 reader 使用新 RustFS endpoint，warehouse bucket/key 路径一致。
- 最近的 Paimon snapshot 能从新 RustFS 读取；新提交的 checkpoint 和 snapshot 正常完成。
- 相同 workload 下，checkpoint/commit 时间或有效写入吞吐有明确改善，且 Flink backpressure 不恶化。
- 新主机两块 SSD 的 IO 延迟、队列、空间及温度处于可接受范围；存储网不是瓶颈。
- 旧 MinIO 保持可回滚状态，直到新服务稳定且迁移校验完成。

## 10. 边界与风险

- 这项变更解决的是 Paimon 与旧主机共享 `/mnt/data` 造成的 IO 竞争；小文件带来的对象/API 放大仍会存在。
- 本方案不提供单盘故障保护；两盘 pool 的故障行为取决于通过验证的 RustFS set 布局，方案依赖旧数据保留和外部备份。
- RustFS pool 不支持原地加盘；扩容需新增满足布局要求的 pool。两盘 pool 在当前实现中有效，自动 EC:1；新增 pool 后旧对象不会自动搬迁，rebalance 会带来额外 IO。
- RustFS 与 Paimon 的兼容性、目标版本多盘行为及性能需在真实 Flink 作业中验证；不要只用裸盘 `fio` 结果代替端到端 Paimon 测试。
- 切换期间需要短暂停止写入，完成最终对象增量复制后再切 endpoint，避免出现新旧存储分叉。
- 本方案不改旧 MinIO/NFS，不在尚未验证性能收益前删除旧对象。

## 参考文档

- [RustFS Docker 安装](https://rustfs.org/installation/docker/)
- [RustFS 单节点多盘模式](https://rustfs.org/installation/linux/single-node-multiple-disk)
- [Apache Paimon 1.4 S3 文件系统](https://paimon.apache.org/docs/1.4/maintenance/filesystems/)
- [Apache Paimon 小文件诊断](https://paimon.apache.org/docs/master/learn-paimon/small-files/)
