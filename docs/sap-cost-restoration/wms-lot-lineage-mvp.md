# WMS 批次血缘 MVP

## 1. 目标与边界

从全量 WMS 事件中建立采购根批次到当前批次的直接血缘，并提供批次号、路径、数量、
单据、工厂和 WMS 仓库信息。当前 Flink SQL 方案固定展开 3 层：

```text
LOTA → LOTB → LOTC → LOTD
```

当前不处理成本计算、SAP 接口、版本回溯、无限递归和拆分/合并数量分摊。
作业不按月份过滤，读取来源表中的全量数据。

本方案统一处理采购入库、库内批次变化和跨仓调拨：先将三类来源标准化写入
`dwm_wms_lot_change`，再依据 `is_lineage_edge` 统一展开到
`dws_wms_lot_origin_allocation`。其中跨仓调拨由出库明细和入库明细匹配生成
`CROSS_WH_TRANSFER` 事件，作为整体血缘链路的一部分；所有来源匹配结果均需经过业务核验。

## 2. 数据链路

```text
dwd_wms_receipt_detail ──────────────> PURCHASE_RECEIPT ─┐
dwd_wms_transfer_detail ─────────────> INNER_WH_MOVE/INNER_WH_RELOT/INNER_WH_CONVERT/UNMAPPED ─┼─> dwm_wms_lot_change
dwd_wms_pick_detail + receipt ───────> CROSS_WH_TRANSFER ───────────────────────────────────────┘         │
                                                                   ↓
                                                dws_wms_lot_origin_allocation
                                                                   ↓
                                                        WMS 批次血缘查询结果
```

这里的 `CROSS_WH_TRANSFER` 不是单独的表或处理层，而是 `dwm_wms_lot_change.operation_type`
中的一种事件类型：出库明细与入库明细匹配后，直接写入统一的批次变化表。

来源规则（统一进入同一条处理链路）：

- `dwd_wms_receipt_detail`：排除入库类型 `T2`、`14`，生成 `PURCHASE_RECEIPT` 根事件。
- `dwd_wms_transfer_detail`：读取状态为 `9` 的记录，生成库内转移、重新编批和内部批次变化事件。
- `dwd_wms_pick_detail` + `dwd_wms_receipt_detail`：匹配 `order_no`、`container_no`，仅处理出库类型 `T1`，生成跨仓 `CROSS_WH_TRANSFER` 事件。

## 3. 直接变化表：`dwm_wms_lot_change`

一行表示一个 WMS 业务事件的一跳变化，主键为 `change_id`。

| 字段 | 含义 |
|---|---|
| `change_id` | SHA-256 幂等键，按来源分支组成：入库=`RECEIPT \| source_document_no \| source_document_line_no \| target_lot_raw`；转移=`WMS_CHANGE \| source_document_no \| source_document_line_no \| source_lot_raw \| target_lot_raw`；跨仓调拨=`CROSS_WH_TRANSFER \| source_document_no \| source_document_line_no \| source_lot_raw \| target_lot_raw \| pick_container_no` |
| `operation_type` | 见下方枚举说明 |
| `source_type_code/name` | WMS 原始类型，保留用于核对 `RELOT`、`XS`、`T3`、`STORER` 等记录 |
| `is_lineage_edge` | 是否进入来源展开；`PURCHASE_RECEIPT`、`CROSS_WH_TRANSFER`、`INNER_WH_RELOT`、`INNER_WH_CONVERT` 为 `TRUE`，`INNER_WH_MOVE`、`UNMAPPED` 为 `FALSE` |
| `parent_lot_instance_id` / `child_lot_instance_id` | 父、子批次实例键，具体组成见下方规则 |
| `source_lot_raw` / `target_lot_raw` | 原始来源、目标批次号 |
| `primary_source_table` | 来源表；跨仓调拨记录为 `dwd_wms_pick_detail,dwd_wms_receipt_detail` |
| `source_document_no/line_no` | 来源单据号和行号，用于回钻；调拨使用出库单号和出库行号 |
| `parent_qty/child_qty/unit` | 父、子数量及单位 |
| `source_warehouse/target_warehouse` | 来源、目标 WMS 仓库；转移分支当前按同一仓库填充 |
| `source_factory/target_factory` | 来源、目标工厂 |
| `source_inventory_location/target_inventory_location` | 来源、目标库存地点 |
| `event_time` | 业务事件时间 |

批次实例键由以下维度按 `|` 拼接，批次号本身不是全局唯一。字段顺序必须保持一致：

```text
货主 | 工厂 | WMS仓库 | 库存地点 | 物料 | 批次号
```

不同来源分支的实际字段映射如下：

| 来源 | 父批次实例键 | 子批次实例键 |
|---|---|---|
| 采购入库 | 空 | `owner_code \| target_factory \| warehouse_code \| target_inventory_location \| material_code \| target_lot_raw` |
| 库内转移/重新编批 | `owner_code \| source_factory \| target_warehouse \| source_inventory_location \| parent_material_code \| source_lot_raw` | `owner_code \| target_factory \| target_warehouse \| target_inventory_location \| child_material_code \| target_lot_raw` |
| 跨仓调拨 | `owner_code \| source_factory \| source_warehouse \| source_inventory_location \| parent_material_code \| source_lot_raw` | `owner_code \| target_factory \| target_warehouse \| target_inventory_location \| child_material_code \| target_lot_raw` |

单据号、行号和调拨容器不放入批次实例键，由 `change_id` 和来源单据字段单独保存。
SQL 使用 `COALESCE(..., '')` 后再 `CONCAT_WS('|', ...)`，因此缺失维度会保留为空字段，不能随意删除分隔位。

事件映射规则：

1. `from_lot = to_lot` 映射为 `INNER_WH_MOVE`，不参与来源展开。
2. 类型为 `RELOT` 的记录映射为 `INNER_WH_RELOT`。
3. `XS`、`T3`、`STORER` 映射为 `INNER_WH_CONVERT`；只有来源批次和目标批次不同时才作为血缘边。
4. 调拨出库与入库匹配结果映射为 `CROSS_WH_TRANSFER`，作为有效血缘边。
5. 其他类型映射为 `UNMAPPED`，不参与来源展开。

操作类型枚举：

| 值 | 含义 | 是否参与来源展开 |
|---|---|---:|
| `PURCHASE_RECEIPT` | 采购入库，建立根采购批次 | 是 |
| `CROSS_WH_TRANSFER` | 跨仓调拨，出库明细与入库明细匹配得到 | 是 |
| `INNER_WH_MOVE` | 同仓移库，库位移动且批次不变 | 否 |
| `INNER_WH_RELOT` | 同仓换批，旧批号到新批号 | 是 |
| `INNER_WH_CONVERT` | 同仓转换，形态、状态或货主转换 | 是（批次变化时） |
| `UNMAPPED` | 未配置的来源单据类型 | 否 |

其他状态枚举：

| 字段 | 值 | 含义 |
|---|---|---|
| `is_lineage_edge` | `TRUE` | 该事件作为一跳血缘边参与展开 |
| `is_lineage_edge` | `FALSE` | 该事件仅保留用于核对，不参与展开 |
| `lineage_status` | `CONFIRMED` | 当前 SQL 已生成的结果状态；不表示数量分摊已完成 |

## 4. 来源展开表：`dws_wms_lot_origin_allocation`

结果表保存“根采购批次 → 当前批次”的展开结果：根批次一行，后续每层一行，最多 3 层。
结果表使用 16 个 bucket；直接变化表按其 SQL 定义使用 4 个 bucket。

| 字段 | 含义 |
|---|---|
| `root_lot_raw` | 根采购批次号 |
| `source_lot_raw` | 当前这一跳的来源批次；根批次行为空 |
| `target_lot_raw` | 当前这一跳的目标批次 |
| `root_factory/source_factory/target_factory` | 根、当前来源、当前目标工厂 |
| `root_warehouse/source_warehouse/target_warehouse` | 根、当前来源、当前目标 WMS 仓库 |
| `path` | 根行直接等于 `root_lot_raw`；展开行按 `前一层 path || ' → ' || target_lot_raw` 拼接 |
| `depth` | 根为 `0`，展开层级为 `1`～`3` |
| `allocated_qty` | 当前展开边的 `child_qty`；不代表已完成拆分/合并分摊 |
| `current_lot_instance_id` | 当前行的 `child_lot_instance_id`；根行等于采购入库的子批次实例键 |
| `origin_lot_instance_id` | 根采购入库行的 `child_lot_instance_id`，沿每一层保持不变 |
| 结果主键 | `current_lot_instance_id \| origin_lot_instance_id`，对应 Paimon 表的复合主键 |
| `purchase_receipt_id` | 根采购入库行的 `change_id`，不是业务单据号 |
| `lineage_status` | 当前 SQL 输出固定为 `CONFIRMED` |
| `source_change_id` | 产生当前展开边的直接变化事件 `change_id`；根行等于 `purchase_receipt_id` |
| `operation_type` | 当前展开边的标准批次变化类型 |
| `source_type_code/name` | 当前展开边对应的 WMS 原始类型 |
| `event_time` | 当前展开边的业务事件时间 |

当前 SQL 使用 `UNION ALL` 在一次 INSERT 中写入根记录和三层结果。直接变化表中的历史事件
不做有效边归并；同一父批次到同一子批次存在大量历史事件时，会放大 JOIN 和 Paimon
写入量。后续如需优化，应单独增加有效边归并规则，不能直接无规则 `DISTINCT`。

## 5. 验收标准

1. 有效入库事件生成一条 `PURCHASE_RECEIPT` 根记录。
2. `LOTA → LOTB → LOTC → LOTD` 生成深度 `1`、`2`、`3` 的结果。
3. 结果直接展示根/来源/目标批次、路径、工厂和 WMS 仓库，不把复合实例键作为批次号展示。
4. 每条结果可通过来源表、单据号、行号和 `source_change_id` 回钻。
5. 所有有效来源事件（包括采购入库、同仓批次变化和 `CROSS_WH_TRANSFER`）均能回钻至对应来源，并进入统一三层展开。
6. 父批次缺失、批次为空或数量不合法的数据不强行建立血缘。

## 6. 其他方案评估

### StarRocks 4.1.x 递归物化视图

见 [wms-lot-origin-allocation-starrocks.sql](wms-lot-origin-allocation-starrocks.sql)。该方案使用
`WITH RECURSIVE` 从 `dwm_wms_lot_change` 展开到没有新节点，并设置安全深度上限；结果保存在
StarRocks 物化视图，不写回 Paimon 结果表。

### Flink DataStream / Java 无限级作业

见 [wms-lot-origin-allocation-flink-datastream.md](wms-lot-origin-allocation-flink-datastream.md)。
该方案编译为 JAR 作业，按 frontier 逐轮展开到没有新增关系，适合需要将无限级结果写回
Paimon 的场景。

### 刷新 StarRocks 外部表元数据

Paimon 表重建或字段变更后，查询前可执行：

```sql
REFRESH EXTERNAL TABLE `paimon`.`default`.dwm_wms_lot_change;
REFRESH EXTERNAL TABLE `paimon`.`default`.dws_wms_lot_origin_allocation;
```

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

## 8. 作业文件

- [`wms-lot-change-rayflow.sql`](./wms-lot-change-rayflow.sql)：全量生成直接批次变化。
- [`wms-lot-origin-allocation-rayflow.sql`](./wms-lot-origin-allocation-rayflow.sql)：全量展开最多 3 层来源。

SQL 文件中的字段定义和实现优先于本文档。
