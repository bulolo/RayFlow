# ESXi 主机 `.18` 实机核查汇总

- 主机：`192.168.103.18`
- 核查日期：2026-11-06
- 核查方式：SSH 只读查询；对目标 depot 执行 profile 查询和 `--dry-run`
- 当前结论：从技术方法上，**可以使用 ESXi 8.0 U3k offline depot ZIP 和 `esxcli software profile update` 执行 7.x 到 8.x 的升级**；Depot 并非只用于同一主版本内打补丁。Broadcom KB 390985 覆盖 ESXi 7.x/8.x，并给出 offline bundle + profile update + reboot 流程。`.18` 对 U3k standard profile 的 dry-run 也成功；`.24` 还曾用同一 depot 从 U3e 成功升级。但这不能替代精确 source-to-target 路径、硬件/固件兼容性、启动布局和业务准备核验，因此 `.18` 目前仍不应仅凭 dry-run 直接升级。

## 实机状态

| 项目 | SSH 实测值 |
|---|---|
| ESXi 版本 | VMware ESXi `7.0.3`，build `21930508`，Update 3，Patch 95 |
| Image Profile | `ESXi-7.0U3n-21930508-standard` |
| 硬件 | Product `2288H V6`，Vendor 显示 `OEM`；序列号 `2106183864XHQ5000017` |
| CPU/内存 | 2 个 CPU 插槽、32 核/64 线程；物理内存约 512 GiB。具体 CPU 型号和 stepping 尚未提取 |
| VMFS datastore | `datastore1`，VMFS-6，约 3.70 TB 容量、1.76 TB 可用 |
| 网卡 | `vmnic0`、`vmnic1`，Intel I350，`igbn`，链路均 Up，1Gb Full |
| 存储控制器 | 两个 Intel Lewisburg SATA AHCI 控制器；Broadcom/LSI MegaRAID 9440-8i（`lsi_mr3`） |
| 启动介质 | ESXi 报告 boot device 为 MegaRAID 9440-8i 下的本地逻辑盘，RAID 5、3 块物理盘；Boot filesystem UUID 对应 `BOOTBANK1`。具体逻辑盘分区布局/容量尚未核实 |
| 运行中的 VM | `data-service`、`k8s-master`、`k8s-worker2`、`k8s-worker7`、`flink-standalone`、`flink-standalone2`、`data-service2`（共 7 台） |
| VM 文件位置 | 上述运行中的 VM 配置文件均位于 `datastore1` |

VM 列表来自 `esxcli vm process list`，只代表运行中的 VM；维护前需再从 vCenter 或主机注册清单核对已关机 VM。

## Depot 核验

文件位于：

```text
/vmfs/volumes/datastore1/VMware-ESXi-8.0U3k-25595708-depot.zip
```

文件大小约 651.1 MiB。主机计算的 SHA256：

```text
d127e29ef535a9bd178bd0f8a73754dd247cda18b3d0cbcce629dea0b8796a99
```

该值与维护文档记录的期望值一致。Depot profile list 返回：

- `ESXi-8.0U3k-25595708-standard`
- `ESXi-8.0U3k-25595708-no-tools`

下面 dry-run 选用 standard profile。

## Dry-run 结果与限制

执行命令：

```bash
esxcli software profile update --dry-run \
  -p ESXi-8.0U3k-25595708-standard \
  -d /vmfs/volumes/datastore1/VMware-ESXi-8.0U3k-25595708-depot.zip
```

命令返回成功，提示 `Dryrun only, host not changed`、将应用 `BootBankInstaller` 和 `LockerInstaller`，并且 `Reboot Required: true`。输出列出大量 8.0 的 VIB 作为将安装项，并因当前 7.0 profile 不同而列出 VIB 移除项；没有 skipped 项。这是工具对包的模拟计算，证明主机可以解析 depot/profile 并完成事务模拟，是正向技术信号；但 dry-run 不是安装结果，也不能验证精确升级路径、硬件/驱动认证或升级后能否正常启动。

当前 VIB 清单中未观察到 `PartnerSupported`/`CommunitySupported` 级别条目；所见条目均为 `VMwareCertified`。不过需要结合完整 `esxcli software vib list` 原始输出和厂商扩展包确认是否有 ESXi 标准清单之外的定制组件，不能仅凭 Acceptance Level 一项排除 OEM 定制。

### Depot 能否用于跨主版本升级

可以。Broadcom [KB 390985：使用 esxcli 升级/更新/打补丁](https://knowledge.broadcom.com/external/article/390985/upgrading-updating-or-applying-a-patch-t.html)适用于 ESXi 7.x 和 8.x，步骤明确使用离线 bundle ZIP，并执行 `esxcli software profile update -d <ZIP> -p <PROFILE>`。Broadcom [KB 390293：从 7.x 安装或升级到 8.x](https://knowledge.broadcom.com/external/article/390293/install-or-upgrade-esxi-from-7x-to-8x.html)也将 esxcli 列为 7.x 到 8.x 的升级方法之一。因此，Depot/profile update 并非只适用于同一主版本内的 patch。

这只说明升级机制可用，不表示任意源版本、目标版本和硬件都可直接升级。`.18` 源版本是 ESXi 7.0 U3n build `21930508`；应在 Broadcom [Upgrade Path / Interoperability Matrix](https://interopmatrix.broadcom.com/) 选择精确源 build 和目标 ESXi 8.0 U3k build `25595708` 确认路径。KB 90408 当前公开表只列早期 ESXi 8.0 GA 至 U1，不能单独证明 U3k 的精确路径。若矩阵要求中间版本，按矩阵分阶段升级；若矩阵接受该组合，profile update + depot 是合适的执行方式。参考：[Broadcom KB 90408](https://knowledge.broadcom.com/external/article?legacyId=90408)。

硬件兼容评估：Broadcom Systems Compatibility Guide 的公开摘要将 `2288H V6` 列在支持 ESXi 7.0 U3 到 8.0 U3 的系统型号中，但这不是该台服务器完整配置的认证证明。必须按机箱具体子型号、CPU 型号、BIOS/BMC、9440-8i 固件/驱动版本及网卡逐项在兼容性指南核验；xFusion 也提供 Compatibility Checker。当前 ESXi 上 `lsi-mr3` 为 VMwareCertified，但目标 8.0 包 dry-run 只是计划使用 depot 中对应驱动，仍需确认控制器/固件组合认证。参考：[Broadcom Systems Compatibility Guide](https://partnerweb.vmware.com/comp_guide2/pdf/vi_systems_guide.pdf)，[xFusion 支持与兼容性入口](https://www.xfusion.com/support/)。

启动布局风险：当前启动设备是 RAID5 逻辑盘且已使用 BOOTBANK1/2；ESXi 8.0 对系统存储布局有要求/变化。采集分区表、启动盘容量、OSDATA 与 scratch/core dump 放置情况，并确认升级安装器对现有分区的处理和可回退启动槽后，才能判定保留安装升级是否可行。不能仅凭 datastore 空间或 dry-run 判断启动盘满足要求。

业务与运行状态：当前至少 7 台 VM 正在该主机运行。逐台核实业务负责人、依赖关系、可迁移目标与停机时长；确认 vCenter 版本与互操作顺序、备份可恢复性、主机配置备份、iBMC/远程控制台、维护窗口及回退责任人。迁移或关闭所有 VM 后再进入维护模式。不得在当前信息下直接执行更新并重启。

## 实测查询命令

```bash
esxcli system version get
esxcli software profile get
esxcli storage filesystem list
esxcli network nic list
esxcli storage core adapter list
esxcli hardware platform get
esxcli vm process list
```

## 注意

- 本次仅执行只读查询与 dry-run，没有更改主机配置、安装 VIB 或重启。
- Depot/profile update 可用于 7.x 到 8.x 升级；精确 source-to-target 路径、硬件兼容性和启动布局仍须确认。dry-run 成功不是这些项目的替代证据。
- 详细 VIB 变更清单请保留本次 dry-run 原始终端输出；本文仅记录摘要。
