# dataCenter-02 部署 RustFS 与新 Paimon 湖仓

## 背景与目标

- **问题背景：** 当前 Flink 作业读写 Paimon 湖较慢，checkpoint 耗时长，存储访问网络也慢；这些现象的瓶颈来源尚未区分，可能涉及磁盘 IO、网络或 Flink/Paimon 作业本身。
- **方案：** 在 dataCenter-02 全新部署 RustFS，为 Paimon 新建湖仓。使用现有 `/mnt/data` 数据 SSD（确认可专用后）和待采购、挂载到 `/mnt/data2` 的独立 SSD，组成一个单节点双盘 SNMD 存储池；Paimon S3 流量规划经 3.x 网络到 dataCenter-02 的 `nic0`。
- **针对的改进：** 新 RustFS 与原存储主机隔离；同一 SNMD 池的两块物理 SSD 共同承载对象 IO，目标是分摊单盘负载；S3 流量切到规划的 3.x 路径。prod 主机仍是 1GbE，每台的网络速率不会因更换交换机而超过 1Gbps。
- **验证与限制：** 只有实际瓶颈落在存储盘或可改善的网络路径时，Paimon 读写和 checkpoint 才可能改善；不预设吞吐翻倍。用相同 Flink 作业对比 Paimon 读写吞吐、checkpoint 时间、网络吞吐/RTT、Flink backpressure 和两盘 IO。双盘 EC:1 提供有限的单盘故障保护，但坏一盘后不能继续写；整机故障仍会中断服务，纠删码也不能替代独立备份。

### 旧 Paimon 存储与 3.x 网络实测

2026-10-29 对旧存储主机 dataCenter-01 做只读核查。旧 Paimon 读写通过 3.x 访问 MinIO：`192.168.3.162:9010`。MinIO 的 9010 端口发布在所有网卡地址，因此 103.x 地址 `192.168.103.162:9010` 也能访问同一服务，但不是当前 Paimon 读写所走的路径。MinIO 数据目录 `/mnt/data/minio-data/data` 位于一块 4TB ZHITAI TiPlus7100s NVMe（XFS，已用约 2.6TB，70%）。本节重点评估 `/mnt/data` 磁盘和 3.x `eth0` 路径。

| 检查项 | 实测结果 | 判断 |
| --- | --- | --- |
| 旧 Paimon 数据盘 `/mnt/data` | 连续数个 1 秒 `iostat` 样本中 `%util` 约 91–100%；写等待约 5–12ms，读写请求较小 | 旧盘当时持续繁忙，磁盘 IO 值得作为主要瓶颈验证；主机运行其他容器，短采样不能把全部 IO 归给 Paimon |
| 旧 Paimon S3 网络 | 作业经 `192.168.3.162:9010` 访问；9010 同时发布在 103.x 网卡上 | 当前 Paimon 流量走 3.x `eth0`；103.x 可访问同一 MinIO 服务，但不承载这批作业的读写 |
| 3.x 网口 | `eth0` 为 `192.168.3.162/23`，Intel I219-LM，全双工 `1000Mb/s`，MTU 1500；到 `192.168.3.164` 的路由选择 `eth0` | 162 的 3.x 口是千兆，链路理论上限约 125MB/s（每个方向）；计划中的 164 3.x 通信路径会经过此网段 |
| 3.x 短时流量 | 10 秒采样：RX 约 46.7MB/s，TX 约 31.8MB/s | 采样时未接近千兆线速；这是 `eth0` 总流量，不是 Paimon 专属流量或业务高峰值 |
| 3.x 连通性 | 到网关 `192.168.2.1` 连续 5 次 ping，0% 丢包，平均 RTT 2.315ms；`rx_missed_errors` 在后续 10 秒没有增加 | 仅能说明这次短测到网关正常，不代表到 164 或 S3 的端到端性能 |

**对新方案的含义：** `/mnt/data` 的短时 IO 观测支持优先验证存储盘压力；旧 Paimon 通过 3.x 访问，因此 `eth0` 是当前作业的实际存储网络路径。10 秒采样显示该口当时未接近千兆线速，但这是网卡汇总流量而非 Paimon 专属流量，不能代表 90 个作业的峰值。新方案将 RustFS endpoint 放到 3.x（`192.168.3.164:9000`）后，应从实际运行 Flink 作业的主机测到 164 的网络吞吐、RTT，并用同一批 Paimon 作业验证端到端读写和 checkpoint。162 的 3.x 网口只有 1GbE，而新方案的 164 `nic0` 规划为 10GbE；prod 作业主机仍各受 1GbE 限制。RustFS 双盘可能缓解磁盘端 IO，但不能据本次短时采样承诺整体提速。[RustFS SNMD 说明](https://rustfs.org/installation/linux/single-node-multiple-disk) · [Paimon 小文件与流式写入](https://paimon.apache.org/docs/master/learn-paimon/small-files/) · [Flink Checkpoint 指标与调优](https://nightlies.apache.org/flink/flink-docs-stable/ops/state/large_state_tuning.html)

## dataCenter-02 资源现状与评估

| 项目 | 已知情况 |
| --- | --- |
| 系统 | Rocky Linux 10.2（内核标识 `el10_2`） |
| 系统盘 | Samsung NVMe，约 512GB；承载系统、`/home` 和启动分区，不纳入 RustFS 数据池 |
| 数据盘 1（现有） | ZHITAI TiPro9000 4TB NVMe，PCIe 5.0 x4，XFS 挂载 `/mnt/data`；已用约 74GB。是否可分配给 RustFS待确认 |
| 数据盘 2（待采购） | 独立 4TB SSD；计划格式化为 XFS 并挂载到 `/mnt/data2`，与数据盘 1 组成双盘池 |
| 数据盘读速 | 4GiB 只读顺序读取约 9.3GB/s；这是裸盘读数，不代表 S3 或 Paimon 吞吐 |
| 存储网卡 | `nic0` 为 10GbE；计划配置为 `192.168.3.164`（3.x），当前尚未配置 IPv4 地址 |

`/mnt/data` 位于 `/dev/nvme0n1`，`/home` 位于另一块物理盘 `/dev/nvme1n1`。因此可临时用 `/mnt/data` 和 `/home` 验证单节点双盘 SNMD 的启动及 S3/Paimon 功能；但 `/home` 所在盘同时承载系统和启动分区，会产生 I/O 竞争，系统盘故障也会导致服务不可用，不能据此评估正式性能或作为最终数据盘。正式部署前，确认 `/mnt/data` 可专用于 RustFS；若不能，则采购两块专用数据 SSD。

prod-01/02/03 保留现有 1GbE 网卡即可接入新交换机，但每台到 dataCenter-02 的链路仍受 1Gbps 限制，是否升级应以实测为准。

## 选型结论：当前采用单节点双盘 SNMD

当前要解决的是 Paimon 湖 IO 集中在单盘的问题。单节点双盘 SNMD 已能让 RustFS 把对象 IO 分布到两块物理盘；在 dataCenter-02 增加一块 SSD 即可实现，不必为分摊磁盘 IO 另建存储节点。**选择 SNMD，是为了用较简单的单机结构分摊双盘 IO，同时避免 MNMD 所需的节点间高速网络和集群配置；这不代表 SNMD 一定比 MNMD 快。SNMD 仍需要客户端到存储的网络，prod 主机的 1GbE 会限制各自访问 RustFS 的速度。**

### 为什么用两块盘

- **分摊 IO：** 单盘时，所有对象 IO 都落在同一块物理盘；两块独立盘加入同一个 SNMD 池后，RustFS 将对象分片分布到两盘，让存储读写使用两块盘的 IO 能力。目标是降低单盘排队，不承诺吞吐翻倍。
- **增加盘故障保护：** 双盘默认 EC:1，数据分片和校验分片分布在两盘；坏一盘后仍可读取，但无法继续写入。容量折损见下表。
- **为什么不是继续单盘：** 单盘 SNSD 不做纠删码；一旦磁盘故障，数据可能丢失，也无法分摊到第二块盘。

MNMD 的主要价值是把磁盘、CPU 和网卡扩展到多台机器，并把纠删码保护扩展到节点故障域。若要求一台存储主机故障后 Paimon 仍能持续写入，应评估至少 4 节点的 MNMD；只有两节点各一盘时，EC:1 丢失一个节点后仍不能继续写入。若当前只需分摊两块盘的 IO，MNMD 会额外引入节点间网络和集群运维，暂时没有必要。

## 方案对比：两节点各一盘 vs 单节点双盘

| 对比项 | 两节点各一盘（MNMD） | 单节点双盘（SNMD，本方案） |
| --- | --- | --- |
| 磁盘与数据布局 | 两个节点各一块盘；同一纠删码集跨节点分布数据分片和校验分片 | 一台机器两块盘；纠删码集在本机两盘间分布数据分片和校验分片 |
| Paimon 湖 IO | 两台机器的磁盘、CPU 和网卡可共同承载负载；增加节点间网络路径和运维复杂度 | 两块盘可分摊磁盘 IO；主机 CPU、内存和网卡仍是共享资源，架构更简单 |
| 网络要求 | 两节点必须互通；RustFS 节点间通信与 S3 共用 TCP 9000。需稳定、低延迟的节点间链路；生产网络建议至少 10GbE，官方硬件指南的入门配置为双 25GbE | 无节点间流量，只需客户端访问 RustFS；S3 流量使用 dataCenter-02 的 3.x `nic0` |
| 故障影响 | 两节点各一盘时，节点故障等于失去一个分片；EC:1 下仍可读，但不能继续写 | 单盘故障后仍可读，但不能继续写；整机故障时整个存储服务不可用 |
| 可用容量 | 两块 4TB 盘按 EC:1 估算约 4TB | 两块 4TB 盘按 EC:1 估算约 4TB |
| 扩容与运维 | 可增加节点和磁盘，但拓扑、网络及纠删码布局更复杂 | 通过新增存储池扩容；每个新池至少两块独立盘，维护单台主机 |

两种两盘布局都能分摊磁盘 IO，不能仅凭拓扑判断哪种 Paimon 吞吐更高；需按相同作业实测。[RustFS 部署模式](https://docs.rustfs.com/en/installation/linux) · [节点间网络与端口](https://docs.rustfs.com/en/operations/status-check) · [生产网络硬件指南](https://docs.rustfs.com/en/installation/requirement/checklists/hardware-checklists) · [纠删码说明](https://github.com/rustfs/docs.rustfs.com/blob/main/content/en/installation/requirement/ec-configuration.md)

## 后续改造方向

### 首次部署：单节点双盘 SNMD

使用两块不同的物理 SSD，分别挂载 XFS，再创建一个双盘 SNMD 存储池：现有 `/mnt/data` 和待采购的新盘 `/mnt/data2`。若 `/mnt/data` 仍承载其他数据或服务、不能分配给 RustFS，则需再准备两块专用数据盘。不要把同一块盘上的两个目录当作双盘。

### 后续扩容

不能给现有池直接加盘。每次扩容至少准备两块独立 SSD，分别格式化为 XFS 并持久挂载；准备空目录 `/mnt/data3/rustfs_data`、`/mnt/data4/rustfs_data`，映射到容器内 `/data/rustfs2`、`/data/rustfs3`。保持原池 `/data/rustfs{0...1}` 的路径、顺序和 set 宽度不变，在 `RUSTFS_VOLUMES` 末尾追加新池：

```yaml
RUSTFS_VOLUMES: "/data/rustfs{0...1} /data/rustfs{2...3}"
```

同时在 Compose 中将 `/mnt/data3/rustfs_data` 绑定到 `/data/rustfs2`，将 `/mnt/data4/rustfs_data` 绑定到 `/data/rustfs3`。

按该版本扩容流程重启 RustFS，再检查池状态和 S3 读写。新写入会按 RustFS 的池放置策略分布到可用池；已有对象仍留在原池，不会因重启自动迁移。需要均衡旧对象时，再执行 rebalance。RustFS 目前不支持每次只加一块盘扩展此双盘布局。[扩容生命周期说明](https://github.com/rustfs/rustfs/blob/main/docs/operations/cluster-lifecycle-operations.md)

### 网络

**Paimon 存储流量走 3.x 网络：**

```text
prod-01（1GbE，3.x）──┐
prod-02（1GbE，3.x）──┼── 新万兆交换机 ──10GbE── nic0（dataCenter-02，192.168.3.164，RustFS S3）
prod-03（1GbE，3.x）──┘

prod 主机到存储各自仍是 1Gbps；三台同时访问时，汇总理论上限约 3Gbps。
RustFS endpoint 使用 `http://192.168.3.164:9000`；prod 主机的 3.x 地址由网络规划分配。
```

- prod-01/02/03 的现有 1GbE 数据口接新交换机千兆端口；dataCenter-02 的 `nic0` 接交换机万兆端口。确认上联接入 3.x 网络，端口和线缆支持对应速率。
- `nic0` 配置 `192.168.3.164`；prod 主机配置网络规划分配的 3.x 地址，确保 Paimon S3 请求走 3.x 网络。
- 从每台 prod 主机到 dataCenter-02 测 `iperf3` 和 RTT，再跑 S3/Paimon 实际读写。MTU 先保持 1500。

## RustFS 初始部署配置

Compose 配置放在系统卷 `/home/rustfs/docker-compose.yaml`，访问密钥保存在同目录权限为 `600` 的 `.env` 文件；对象数据仍放在数据盘。固定 RustFS 镜像版本，不使用 `latest`。以下配置需要两块独立数据 SSD 已挂载：

```yaml
services:
  rustfs-checkpoint:
    image: rustfs/rustfs:1.0.4
    container_name: rustfs_checkpoint
    restart: unless-stopped
    environment:
      RUSTFS_ACCESS_KEY: ${RUSTFS_ACCESS_KEY:?Set RUSTFS_ACCESS_KEY in .env}
      RUSTFS_SECRET_KEY: ${RUSTFS_SECRET_KEY:?Set RUSTFS_SECRET_KEY in .env}
      RUSTFS_CONSOLE_ENABLE: "true"
      RUSTFS_VOLUMES: "/data/rustfs{0...1}"
      RUSTFS_CONSOLE_ADDRESS: "0.0.0.0:9001"
    ports:
      - "192.168.3.164:9000:9000"
      - "127.0.0.1:9001:9001"
    volumes:
      - type: bind
        source: /mnt/data/rustfs_data
        target: /data/rustfs0
        bind:
          create_host_path: false
          selinux: Z
      - type: bind
        source: /mnt/data2/rustfs_data
        target: /data/rustfs1
        bind:
          create_host_path: false
          selinux: Z
    stop_grace_period: 1m
```

启动前确认 `/mnt/data/rustfs_data` 位于现有数据 SSD 上，且该盘已确认可分配给 RustFS；确认待采购 SSD 已挂载到 `/mnt/data2`，再创建空目录 `/mnt/data2/rustfs_data`。两个 RustFS 数据目录必须在不同物理 SSD 上，且权限正确。Compose 长格式绑定会在数据源不存在时阻止启动，避免误把系统盘目录当成数据盘。启动前还需将 `192.168.3.164` 配置到 `nic0`；9000 仅绑定该 3.x 地址，9001 仅绑定本机回环地址，通过 SSH 隧道管理。S3 当前使用 HTTP；若启用 HTTPS，需配置证书并同步修改 Paimon endpoint。若现有 `/mnt/data` 不能分配给 RustFS，需将第一条数据路径改为另一块专用 SSD 上的目录。

部署后核对 pool/set 宽度和 EC parity。未来扩容时按固定版本文档追加一个至少两盘的新 pool，不改变 `pool0` 的路径或 set 宽度。

## 新建 Paimon 湖仓

在 Flink 环境安装与当前 Flink/Paimon 版本匹配的 `paimon-s3` 插件，为新 RustFS 创建空 bucket（例如 `lakedata`），再创建新的 Catalog：

```sql
CREATE CATALOG paimon_rustfs WITH (
  'type' = 'paimon',
  'warehouse' = 's3://lakedata/production',
  's3.endpoint' = 'http://192.168.3.164:9000',
  's3.access-key' = '<PAIMON_ACCESS_KEY>',
  's3.secret-key' = '<PAIMON_SECRET_KEY>',
  's3.path.style.access' = 'true'
);
```

将 endpoint 配成 Flink 可访问的 RustFS 存储网地址。Catalog 凭据必须与 RustFS 凭据一致，或使用已获该 bucket 访问权限的专用账号。新表从空状态创建，按新环境配置启动 Flink 作业。

## 部署与验收

1. 核对 dataCenter-02 的 CPU、内存、操作系统、磁盘目录、现有服务和端口。
2. 从 Flink 主机测到 dataCenter-02 的网络吞吐和 RTT。
3. 确认两块盘为不同物理 SSD、`/mnt/data2` 已挂载，并准备 `.env` 凭据及网络访问控制。
4. 在 `/home/rustfs` 启动 Compose：`docker compose up -d`；创建 bucket，验证 S3 PUT、GET、LIST 和 multipart。
5. 创建新 Paimon Catalog、空表和作业，验证首个 snapshot、后续 checkpoint、snapshot 读取及 `$files` 查询。
6. 记录 Paimon 写入吞吐、checkpoint/commit 时间、backpressure、磁盘 IO、温度及网络利用率。

验收要求：新 Paimon 湖仓可正常读写；checkpoint 和 snapshot 稳定完成；凭据、TLS、自启和监控已配置；网络和磁盘没有持续成为瓶颈。裸盘 9.3GB/s 读速不能替代 S3/Paimon 端到端测试。

## 参考

- [RustFS 部署模式与生产拓扑](https://docs.rustfs.com/en/installation/linux)
- [RustFS 可用性与硬件要求](https://rustfs.org/upgrade-scale/availability-and-resiliency)
- [RustFS 存储池扩容与生命周期](https://github.com/rustfs/rustfs/blob/main/docs/operations/cluster-lifecycle-operations.md)
- [RustFS 纠删码配置](https://github.com/rustfs/docs.rustfs.com/blob/main/content/en/installation/requirement/ec-configuration.md)
- [RustFS Docker 安装](https://rustfs.org/installation/docker/)
- [Apache Paimon S3 文件系统配置](https://paimon.apache.org/docs/1.4/maintenance/filesystems/)
- [Apache Paimon 小文件与流式写入](https://paimon.apache.org/docs/master/learn-paimon/small-files/)
- [Apache Flink 大状态与 Checkpoint 调优](https://nightlies.apache.org/flink/flink-docs-stable/ops/state/large_state_tuning.html)
