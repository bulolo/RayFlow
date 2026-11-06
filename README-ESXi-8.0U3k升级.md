# ESXi 8.0U3e 升级到 8.0U3k 指南（试升级主机 .24）

本文记录试升级主机 `192.168.103.24` 从 ESXi 8.0 Update 3e 到 8.0 Update 3k 的操作与结果。升级已完成，当前 build 为 `25595708`，Image Profile 为 `(Updated) ESXi-8.0U3k-25595708-standard`。

## 主机与指南信息对照

| 检查项 | 实测结果 | 结论 |
|---|---|---|
| 当前版本 | ESXi 8.0.3 build `25595708`；`(Updated) ESXi-8.0U3k-25595708-standard` | 升级完成并经重启确认 |
| 目标 profile | `(Updated) ESXi-8.0U3k-25595708-standard` | 已成功应用 standard profile |
| Depot 与校验 | ZIP 位于 `/vmfs/volumes/datastore2/VMware-ESXi-8.0U3k-25595708-depot.zip`；SHA256 与记录值一致 | 文件和 profile 已核实 |
| Datastore | `datastore1`、`datastore2` 均为已挂载 VMFS-6；4 台运行中的 VM 位于 `datastore2` | Depot 已在 `datastore2`，路径可用 |
| 硬件 | XFUSION G5500 V7；Intel I350/X550、Broadcom/LSI MegaRAID 9540-8i、Huawei NVMe ES3500P V6 | 升级后设备均被识别；不等于厂商兼容性认证 |
| VM 与维护模式 | 4 台 VM 已运行；维护模式 `Disabled` | 主机已恢复服务，业务功能仍需确认 |

## 实机核实详情（2026-11-06）

经 SSH 读取确认，主机当前版本为 ESXi 8.0.3 build `24677879`，Image Profile 为 `ESXi-8.0U3e-24677879-standard`。主机产品为 XFUSION G5500 V7，序列号 `2106184896X3R5000023`（内部文档留存时可按需要脱敏）。已挂载的 VMFS-6 数据存储为：

| 名称 | UUID | 容量 | 可用 |
|---|---|---:|---:|
| `datastore2` | `68b55602-2dc3-a105-ea52-347379dd6e12` | 3.84 TB | 2.12 TB |
| `datastore1` | `68b67daf-6eff-0ee9-68f9-347379dd6e12` | 342.0 GB | 340.5 GB |

以上容量按命令返回字节数换算，显示值取近似十进制。Depot 已实际存放在 `/vmfs/volumes/datastore2/VMware-ESXi-8.0U3k-25595708-depot.zip`；旧记录中“文件不在 datastore1”描述的是上传前状态，现已解决。

升级前网卡查询显示：`vmnic0` 为 Intel I350（`igbn`，链路 Down），`vmnic1` 为 Intel I350（Up，1Gb），`vmnic2` 为 Intel X550（Up，1Gb），`vmnic3` 为 Intel X550（Down）。存储控制器包括 Intel SATA AHCI、Broadcom/LSI MegaRAID 9540-8i（`lsi_mr3`，升级后查询型号）及 Huawei NVMe SSD ES3500P V6 3.84TB（`nvme_pcie`）。上述是当前识别状态，不代表已完成厂商兼容性认证。

`esxcli vm process list` 当前列出 4 台运行中的 VM：`ai-01-app`、`k8s-worker5`、`ai-03-deploy`、`ai-02-train`，均位于 `datastore2`。该命令只列运行中的 VM，不是完整注册清单。主机名查询为 `localhost`。本次硬件平台查询成功；先前建议的 `esxcli system hardware platform get` 命令空间无效，应使用 `esxcli hardware platform get`。

Depot SHA256 为 `d127e29ef535a9bd178bd0f8a73754dd247cda18b3d0cbcce629dea0b8796a99`，与期望值一致。Profile list 确认有 standard 和 no-tools 两个 profile，升级使用 standard。升级命令执行成功，日志记录 profile update successful；重启前运行版本仍显示 U3e，重启后变为 U3k。

## 下载升级包

当前主机上的 ZIP 与记录的 SHA256 一致。该 ZIP 来源为第三方镜像（非 Broadcom 官方下载地址）：

[下载 VMware-ESXi-8.0U3k-25595708-depot.zip](https://mirror.kuzeydc.com/Vmware/ESXi/8.X/VMware-ESXi-8.0U3k-25595708-depot.zip)

该链接不是 Broadcom 官方下载地址。下载后，先在 Mac 上校验 SHA256：

```bash
shasum -a 256 VMware-ESXi-8.0U3k-25595708-depot.zip
```

期望 SHA256：

```text
d127e29ef535a9bd178bd0f8a73754dd247cda18b3d0cbcce629dea0b8796a99
```

校验值不一致时不要使用该文件。Broadcom 发布说明：[ESXi 8.0 U3k Release Notes](https://techdocs.broadcom.com/us/en/vmware-cis/vsphere/vsphere/8-0/release-notes/esxi-update-and-patch-release-notes/vsphere-esxi-80u3k-release-notes.html)。

## 升级前准备

1. 安排维护窗口。迁移或关闭运行在该主机上的虚拟机。
2. 备份虚拟机数据和 ESXi 主机配置，并确认 iBMC/远程控制台可用。
3. 核对 XFUSION G5500 V7、MegaRAID、I350/X550 网卡及 Huawei NVMe 对应的厂商兼容性和固件/驱动要求；dry-run 通过不能替代厂商兼容性确认。
4. 将主机置于维护模式。
5. 将校验后的 ZIP 上传到空间充足且主机可访问的数据存储。建议使用 `datastore2`（可用约 2.12 TB）；也可选择 `datastore1`（可用约 340.5 GB）。以下以 `datastore2` 为例：

   ```text
   /vmfs/volumes/datastore2/VMware-ESXi-8.0U3k-25595708-depot.zip
   ```

本文使用 ESXi profile 更新命令，不需要在安装器中选择磁盘。ZIP 不是启动 ISO。下方命令使用 `.24` 当前已核实的实际路径；若将来移动文件，再替换 `-d` 参数路径。

## 检查升级包和执行预检查

SSH 登录 `192.168.103.24`，列出 Depot ZIP 中的 Image Profile：

```bash
esxcli software sources profile list \
  -d /vmfs/volumes/datastore2/VMware-ESXi-8.0U3k-25595708-depot.zip
```

已确认输出包含 `ESXi-8.0U3k-25595708-standard`。如果重新上传了其他 depot 或更换文件，应重新核对 profile 和 SHA256。

先运行 dry-run，不会安装更新：

```bash
esxcli software profile update --dry-run \
  -p ESXi-8.0U3k-25595708-standard \
  -d /vmfs/volumes/datastore2/VMware-ESXi-8.0U3k-25595708-depot.zip
```

### 本次 dry-run 结果（2026-11-06）

2026-11-06 09:14 UTC 再次运行 dry-run 成功，提示 `Dryrun only, host not changed`，应用 `BootBankInstaller` 和 `LockerInstaller`，要求重启；退出码为 0，未报告依赖冲突或阻断。计划更新系统组件及 NVMe/网卡等驱动，包括 `esx-base`、`esxio-base` 和 `tools-light`。`VIBs Removed` 中列出的是当前旧版本对应的 VIB（包括旧版 `esx-base`、驱动和 tools-light），由更新替换；大量与本机无关的 depot VIB 列在 `VIBs Skipped`，不是卸载项目。请保留完整原始输出供变更评审。

dry-run 仅模拟升级，实际升级已在维护模式且无运行中 VM 时完成。Removed 列表中的旧版 VIB 由新版本替换；Skipped 项未被安装。升级后设备均被识别，但仍建议按业务流程检查服务功能。

## 执行升级

**以下为已完成的升级命令记录，不要重复执行。**

```bash
esxcli software profile update \
  -p ESXi-8.0U3k-25595708-standard \
  -d /vmfs/volumes/datastore2/VMware-ESXi-8.0U3k-25595708-depot.zip
```

命令成功完成后重启：

```bash
reboot
```

## 升级后检查

主机启动后检查版本、存储与网卡：

```bash
vmware -v
esxcli software profile get
esxcli storage filesystem list
esxcli network nic list
```

重启后确认版本/build 为 ESXi 8.0.3 build `25595708`，profile 为 `(Updated) ESXi-8.0U3k-25595708-standard`。`datastore1`、`datastore2`、OSDATA、BOOTBANK1/2 均已挂载。I350/X550 网卡、MegaRAID 9540-8i、Huawei NVMe 均被识别；链路状态与升级前一致。维护模式为 Disabled，4 台 VM 均已启动。还需由业务方验证各 VM 内部服务。

## 回退与异常处理

若预检查或升级过程报错，保留完整错误输出，不要用 `--ok-to-remove` 绕过驱动冲突。升级成功但启动/设备异常时，可通过远程控制台检查启动菜单是否提供上一启动环境；是否可回退取决于升级方式和可用启动槽状态，升级前应确认远程控制台可用并具备主机配置备份。回退后仍需核对 datastore、设备与 VM 文件，再恢复业务。需要重装时，先按具体安装流程确认磁盘/VMFS 保留选项，不能仅凭“升级”字样推断数据会保留。

