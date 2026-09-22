# WMS 批次血缘 MVP

## 1. 目标与边界

从全量 WMS 事件中建立采购根批次到当前批次的直接血缘，并提供批次号、路径、数量、
单据、工厂和 WMS 仓库信息。当前 Flink SQL 方案固定展开 3 层：

```text
LOTA → LOTB → LOTC → LOTD
```

当前不处理成本计算、SAP 接口、版本回溯、无限递归和拆分/合并数量分摊。
作业不按月份过滤，读取来源表中的全量数据。

本方案统一处理采购入库、库内批次变化和跨仓调拨：所有来源先标准化为批次事件，统一写入
`dwm_wms_lot_change`，再依据 `is_lineage_edge` 将可参与血缘的事件展开到
`dws_wms_lot_origin_allocation`。事件类型由 `operation_type` 表示，采购入库、库内移库、
同仓换批、同仓转换、跨仓调拨和未配置类型都遵循同一套事件明细结构。跨仓调拨只是其中一种
事件类型，由出库明细和入库明细匹配生成；所有来源匹配结果均需经过业务核验。

## 2. 数据链路

```text
dwd_wms_receipt_detail ──────────────> 批次事件：PURCHASE_RECEIPT ─┐
dwd_wms_transfer_detail ─────────────> 批次事件：INNER_WH_MOVE / INNER_WH_RELOT /
                                      INNER_WH_CONVERT / UNMAPPED ─┼─> dwm_wms_lot_change
dwd_wms_pick_detail + receipt ───────> 批次事件：CROSS_WH_TRANSFER ─┘         │
                                                                            ↓
                                                         dws_wms_lot_origin_allocation
                                                                            ↓
                                                                 WMS 批次血缘查询结果
```

图中的每个 `PURCHASE_RECEIPT`、`INNER_WH_MOVE`、`INNER_WH_RELOT`、`INNER_WH_CONVERT`、
`CROSS_WH_TRANSFER` 和 `UNMAPPED` 都是 `dwm_wms_lot_change.operation_type` 的事件值，
不是独立的表或处理层。各来源生成事件后，都直接写入统一的批次变化表；只有
`is_lineage_edge = TRUE` 的事件才继续进入血缘展开。具体规则如下：

- `dwd_wms_receipt_detail` 生成 `PURCHASE_RECEIPT` 根事件；
- `dwd_wms_transfer_detail` 生成 `INNER_WH_MOVE`、`INNER_WH_RELOT`、`INNER_WH_CONVERT` 或 `UNMAPPED` 事件；
- `dwd_wms_pick_detail + dwd_wms_receipt_detail` 匹配生成 `CROSS_WH_TRANSFER` 事件；
- 所有事件均保留 `source_type_code`、`source_type_name` 和来源单据字段，便于回查。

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

1. 先按 `source_type_code/source_type_name` 识别明确业务类型：`RELOT` 映射为 `INNER_WH_RELOT`，
   `XS`、`T3`、`STORER` 映射为 `INNER_WH_CONVERT`。
2. 只有在没有明确转换类型时，`from_lot = to_lot` 才映射为 `INNER_WH_MOVE`。
3. `INNER_WH_RELOT` 和 `INNER_WH_CONVERT` 是否参与血缘展开，按完整父/子批次实例键是否变化判断，
   不能只比较裸批次号；同批次号但工厂、库存地点、物料或货主变化时仍保留血缘边。
4. 调拨出库与入库匹配结果映射为 `CROSS_WH_TRANSFER`，作为有效血缘边。
5. 其他类型映射为 `UNMAPPED`，不参与来源展开。

操作类型枚举：

| 值 | 含义 | 是否参与来源展开 |
|---|---|---:|
| `PURCHASE_RECEIPT` | 采购入库，建立根采购批次 | 是 |
| `CROSS_WH_TRANSFER` | 跨仓调拨，出库明细与入库明细匹配得到 | 是 |
| `INNER_WH_MOVE` | 未命中明确转换类型，且父子实例未发生批次/属性变化的同仓移库 | 否 |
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

## 7. 常见业务场景

| 场景 | `dwm_wms_lot_change` | `dws_wms_lot_origin_allocation` | 查询重点 |
|---|---|---|---|
| 采购入库建根 | `PURCHASE_RECEIPT`，父批次为空 | `depth=0` 的根记录 | 核对采购单、入库数量和根批次实例 |
| 同仓移库 | `INNER_WH_MOVE`，批次不变 | 不生成血缘边 | 只在直接变化表核对库位变化 |
| 同仓换批 | `INNER_WH_RELOT` | 生成一跳或多跳来源 | 查看 `path`、`source_change_id` |
| 库存/货主转换 | `INNER_WH_CONVERT` | 批次变化时生成血缘边 | 核对 `source_type_code` 为 `XS/T3/STORER` |
| 跨仓调拨 | `CROSS_WH_TRANSFER` | 作为跨仓来源边展开 | 核对出库容器、出库单和入库批次 |
| 同一批次多次采购 | 多条 `PURCHASE_RECEIPT` 事件 | 按批次实例和根实例去重 | 需要逐笔核对时回查直接变化表 |
| 有变化但无采购根 | 有 `INNER_*` 或 `CROSS_WH_TRANSFER` | 不会生成 `CONFIRMED` 根链 | 使用目标批次向上诊断 SQL |

`dws_wms_lot_origin_allocation` 是关系结果，不是采购事件明细。同一
`child_lot_instance_id` 对应多次采购时，结果表按复合主键去重；逐笔事件必须回查
`dwm_wms_lot_change`，不能根据结果表行数反推采购事件数。

## 8. 异常诊断与核对 SQL

以下查询均只读，不修改 Paimon 表。查询批次时优先使用完整的
`lot_instance_id`，不要只使用裸批次号，因为同一批次号可能存在于不同仓库、工厂或库存地点。

### 8.1 查询当前批次的确认血缘

```sql
SELECT
  root_lot_raw,
  source_lot_raw,
  target_lot_raw,
  path,
  depth,
  root_warehouse,
  target_warehouse,
  allocated_qty,
  operation_type,
  source_change_id,
  event_time
FROM `paimon`.`default`.dws_wms_lot_origin_allocation
WHERE current_lot_instance_id = '替换为完整目标批次实例键'
ORDER BY depth;
```

### 8.2 回查具体采购事件

结果表中的 `purchase_receipt_id` 是 `dwm_wms_lot_change.change_id`，不是业务单据号。
同一个根批次实例可能回查出多条采购事件，这是预期行为。

```sql
SELECT
  c.change_id,
  c.source_document_no,
  c.source_document_line_no,
  c.child_lot_instance_id,
  c.target_lot_raw,
  c.child_qty,
  c.unit,
  c.owner_code,
  c.event_time
FROM `paimon`.`default`.dwm_wms_lot_change c
JOIN `paimon`.`default`.dws_wms_lot_origin_allocation a
  ON c.child_lot_instance_id = a.origin_lot_instance_id
WHERE a.current_lot_instance_id = '替换为完整目标批次实例键'
  AND c.operation_type = 'PURCHASE_RECEIPT'
ORDER BY c.event_time, c.change_id;
```

### 8.3 检查采购事件重复使用批次实例

```sql
SELECT
  child_lot_instance_id,
  COUNT(*) AS purchase_event_count,
  SUM(child_qty) AS total_receipt_qty,
  MIN(event_time) AS first_event_time,
  MAX(event_time) AS last_event_time
FROM `paimon`.`default`.dwm_wms_lot_change
WHERE operation_type = 'PURCHASE_RECEIPT'
GROUP BY child_lot_instance_id
HAVING COUNT(*) > 1
ORDER BY purchase_event_count DESC;
```

### 8.4 检查有变化边但没有采购根的实例

```sql
SELECT DISTINCT
  e.child_lot_instance_id,
  e.target_lot_raw,
  e.operation_type,
  e.source_type_code,
  e.parent_lot_instance_id,
  e.change_id,
  e.event_time
FROM `paimon`.`default`.dwm_wms_lot_change e
LEFT JOIN `paimon`.`default`.dwm_wms_lot_change r
  ON r.operation_type = 'PURCHASE_RECEIPT'
 AND r.child_lot_instance_id = e.parent_lot_instance_id
WHERE e.is_lineage_edge = TRUE
  AND e.parent_lot_instance_id IS NOT NULL
  AND r.change_id IS NULL
ORDER BY e.event_time;
```

### 8.5 检查同批次号但实例键不一致

```sql
SELECT
  e.parent_lot_instance_id,
  e.source_lot_raw,
  e.source_factory,
  e.source_warehouse,
  r.child_lot_instance_id AS candidate_root_instance_id,
  r.target_factory AS root_factory,
  r.target_warehouse AS root_warehouse
FROM `paimon`.`default`.dwm_wms_lot_change e
JOIN `paimon`.`default`.dwm_wms_lot_change r
  ON r.operation_type = 'PURCHASE_RECEIPT'
 AND r.target_lot_raw = e.source_lot_raw
 AND r.child_lot_instance_id <> e.parent_lot_instance_id
WHERE e.is_lineage_edge = TRUE;
```

该结果表示裸批次号相同，但完整实例键不同。常见原因是跨仓、工厂、库存地点、物料或货主发生变化，不能直接按批次号强行连接。

### 8.6 目标批次向上追溯诊断

最多六层的目标向上追溯、采购根匹配和断链分类，见
[wms-lot-lineage-diagnosis-starrocks.sql](wms-lot-lineage-diagnosis-starrocks.sql)。它会区分：

- `CONFIRMED_PURCHASE_ROOT`：找到完全相同的采购根实例；
- `CHAIN_WITHOUT_PURCHASE_ROOT`：存在变化链，但没有采购根；
- `INSTANCE_KEY_MISMATCH`：批次号相同，但完整实例键不同；
- `CROSS_WAREHOUSE_OR_ATTRIBUTE_BREAK`：候选采购根的仓库或工厂属性不一致。

### 8.7 检查结果表是否因复合主键去重

```sql
SELECT COUNT(*) AS purchase_events
FROM `paimon`.`default`.dwm_wms_lot_change
WHERE operation_type = 'PURCHASE_RECEIPT';

SELECT COUNT(DISTINCT child_lot_instance_id) AS distinct_purchase_instances
FROM `paimon`.`default`.dwm_wms_lot_change
WHERE operation_type = 'PURCHASE_RECEIPT';

SELECT COUNT(*) AS lineage_rows
FROM `paimon`.`default`.dws_wms_lot_origin_allocation;
```

第一项是事件数，第二项是采购批次实例数，第三项是去重后的血缘关系行数，三者不要求相等。

## 9. 查询示例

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

## 10. 作业文件

- [`wms-lot-change-rayflow.sql`](./wms-lot-change-rayflow.sql)：全量生成直接批次变化。
- [`wms-lot-origin-allocation-rayflow.sql`](./wms-lot-origin-allocation-rayflow.sql)：全量展开最多 3 层来源。
- [`wms-lot-lineage-diagnosis-starrocks.sql`](./wms-lot-lineage-diagnosis-starrocks.sql)：目标批次向上追溯和断链诊断。

SQL 文件中的字段定义和实现优先于本文档。
