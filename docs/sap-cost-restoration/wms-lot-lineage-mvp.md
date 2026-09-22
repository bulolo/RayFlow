# WMS 批次血缘 MVP

## 1. 目标与边界

根据当前 WMS 批次查询根采购批次，并展示中间变化、数量、WMS 单据、工厂和仓库。当前固定处理 2026 年 8 月，来源展开最多 3 层：

```text
LOTA → LOTB → LOTC → LOTD
```

本 MVP 不处理成本计算、外部系统接口、版本回溯、无限递归、拆分合并分摊和正式跨仓调拨血缘。

调拨出库 `T1/95`、调拨入库 `T2/14` 只进入 StarRocks 待评估清单，标记 `PENDING_EVALUATION`，不写入已确认血缘表。

## 2. 数据链路

```text
dwd_wms_receipt_detail  ───────┐
dwd_wms_transfer_detail ───────┼─> dwm_wms_lot_change
                               │
dwd_wms_pick_detail (T1/95) ───┴─> 调拨待评估清单
                                      ↓
                         dws_wms_lot_origin_allocation
                                      ↓
                            WMS 批次血缘查询结果
```

主来源：

- `dwd_wms_receipt_detail`：非调拨入库，建立采购根批次。
- `dwd_wms_transfer_detail`：库内转移、重新编批号和内部批次变化。
- `dwd_wms_pick_detail`：仅识别 T1/95 调拨出库，形成待评估记录。

当前过滤条件：

```sql
dt >= '20260801' AND dt < '20260901'
```

## 3. 批次实例键

批次号不是全局唯一值。内部实例键由以下维度拼接：

```text
货主 | 工厂 | WMS仓库 | 库存地点 | 物料 | 批次号
```

单据号和行号不放入实例键，由 `change_id`、`source_document_no`、`source_document_line_no` 单独保存。业务查询优先使用“WMS 仓库号 + 批次号”，必要时增加工厂、库存地点和物料。

## 4. 直接变化表：`dwm_wms_lot_change`

一行表示一个 WMS 事件的一跳变化。

| 字段 | 说明 |
|---|---|
| `change_id` | 来源类型、单据号、行号和批次组合后的 SHA-256 幂等键 |
| `operation_type` | `PURCHASE_RECEIPT`、`MOVE`、`RELOT`、`INTERNAL_CHANGE`、`UNMAPPED` |
| `source_type_code/name` | WMS 原始单据类型，保留用于核对 `RELOT`、`XS`、`T3`、`STORER` 等类型 |
| `is_lineage_edge` | 是否参与来源展开；批次不变的 `MOVE` 为 `FALSE` |
| `parent_lot_instance_id` / `child_lot_instance_id` | 父、子批次内部实例键 |
| `source_lot_raw` / `target_lot_raw` | 原始来源、目标批次号 |
| `primary_source_table`、单据号/行号 | 唯一主来源和 WMS 回钻信息 |
| 父/子数量、单位 | `parent_qty`、`child_qty`、`unit` |
| 组织字段 | 货主、来源/目标仓库、工厂、库存地点 |
| `event_time` | 业务事件时间 |

处理规则：

1. 入库批次非空、数量大于 0，排除 `order_type_code` 为 `T2`、`14`，生成 `PURCHASE_RECEIPT` 根记录。
2. 转移要求 `status_code='9'`、来源/目标批次非空、来源/目标数量大于 0。
3. `from_lot=to_lot` 映射为 `MOVE`；类型为 `RELOT` 的记录映射为 `RELOT`；`XS`、`T3`、`STORER` 统一映射为 `INTERNAL_CHANGE`；其他类型为 `UNMAPPED`。
4. `RELOT`、`INTERNAL_CHANGE` 只有在来源批次和目标批次不同时才生成有效血缘边。
5. `dwd_wms_transfer_detail` 当前只有一个 `warehouse_code`，一期按同一物理仓处理；跨仓调拨不作为已确认血缘。

## 5. 来源展开表：`dws_wms_lot_origin_allocation`

该表按直接变化边展开最多 3 层，保存“根批次 → 当前批次”的结果。

| 字段 | 说明 |
|---|---|
| `root_lot_raw` | 根采购批次号 |
| `source_lot_raw` | 当前这一跳来源批次；根批次行为空 |
| `target_lot_raw` | 当前这一跳目标批次 |
| `root_factory/source_factory/target_factory` | 根、当前来源、当前目标工厂 |
| `root_warehouse/source_warehouse/target_warehouse` | 根、当前来源、当前目标 WMS 仓库 |
| `path` | 完整路径，如 `LOTA → LOTB → LOTC` |
| `depth` | 根为 0，展开层级为 1～3 |
| `allocated_qty` | 当前来源归属数量 |
| 内部实例键 | `current_lot_instance_id`、`origin_lot_instance_id` |
| 来源信息 | `purchase_receipt_id`、`source_change_id`、`operation_type`、`source_type_code/name`、`event_time` |
| `lineage_status` | 当前 MVP 生成的有效结果为 `CONFIRMED` |

根批次自身保留一行：`root_lot_raw = target_lot_raw`、`depth=0`、`source_lot_raw=NULL`。

## 6. 操作

### 刷新 StarRocks 外部表元数据

Paimon 表重建、字段调整或 Flink 作业重新生成结果后，StarRocks 可能仍使用旧的外部表元数据。查询前执行：

```sql
REFRESH EXTERNAL TABLE
  `paimon`.`default`.dwm_wms_lot_change;

REFRESH EXTERNAL TABLE
  `paimon`.`default`.dws_wms_lot_origin_allocation;
```

该操作只刷新 StarRocks 缓存的外部表元数据，不会修复新旧 Parquet 文件混用造成的类型冲突。若仍出现 `INT32 -> VARCHAR` 等读取错误，需要清理旧结果表目录后重新生成。

## 7. 查询示例

```sql
SELECT
  root_lot_raw,
  source_lot_raw,
  target_lot_raw,
  root_warehouse,
  source_warehouse,
  target_warehouse,
  path,
  depth,
  allocated_qty,
  operation_type
FROM `paimon`.`default`.dws_wms_lot_origin_allocation
WHERE target_warehouse = 'wmwhse1'
  AND target_lot_raw = 'LOTC';
```

## 8. 验收标准

1. 有效入库行生成一条 `PURCHASE_RECEIPT` 根记录。
2. 已确认的 `LOTA → LOTB → LOTC → LOTD` 生成深度 1、2、3 的结果。
3. 结果直接展示根/来源/目标批次、路径、工厂和 WMS 仓库，不把复合实例键当作批次号展示。
4. 每条结果可回钻至来源表、单据号和单据行号。
5. 调拨记录不会写入一期已确认血缘结果。
6. 父批次缺失、数量不一致或无法配对的数据不强行推断。

## 9. 作业文件

- [`wms-lot-change-rayflow.sql`](./wms-lot-change-rayflow.sql)：生成直接批次变化。
- [`wms-lot-origin-allocation-rayflow.sql`](./wms-lot-origin-allocation-rayflow.sql)：最多展开 3 层来源。

SQL 文件中的字段定义和实现优先于本文档。
