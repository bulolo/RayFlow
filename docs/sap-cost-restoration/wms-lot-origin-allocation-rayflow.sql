-- RayFlow 作业：WMS 批次来源归属生成（MVP）
-- 作业类型：Flink SQL / Batch
-- 说明：读取 dwm_wms_lot_change，按层展开采购根批次来源。
-- MVP 范围：暂时只展开 3 层，覆盖 LOTA → LOTB → LOTC → LOTD。
-- 第 4 层及更深层级暂不生成；后续如需无限层级，再单独改为多轮展开方案。

SET 'execution.runtime-mode' = 'BATCH';

-- RayFlow 运行时注入开发环境 Paimon Catalog。
${paimon-catalog}

DROP TABLE IF EXISTS `paimon`.`default`.dws_wms_lot_origin_allocation;

CREATE TABLE `paimon`.`default`.dws_wms_lot_origin_allocation (
  root_lot_raw STRING COMMENT '根采购批次号，业务展示字段',
  source_lot_raw STRING COMMENT '当前这一跳的来源批次号，业务展示字段；根批次行为空',
  target_lot_raw STRING COMMENT '当前归属目标批次号，业务展示字段',
  root_factory STRING COMMENT '根批次工厂编码',
  source_factory STRING COMMENT '当前这一跳来源批次工厂编码；根批次行为空',
  target_factory STRING COMMENT '当前目标批次工厂编码',
  root_warehouse STRING COMMENT '根批次 WMS 仓库号',
  source_warehouse STRING COMMENT '当前这一跳来源批次的 WMS 仓库号；根批次行为空',
  target_warehouse STRING COMMENT '当前目标批次 WMS 仓库号',
  path STRING COMMENT '批次路径',
  depth INT COMMENT '来源层级，根批次为0',
  allocated_qty DECIMAL(20, 6) COMMENT '归属数量',
  current_lot_instance_id STRING COMMENT '当前批次内部实例键，仅用于关联和唯一定位',
  origin_lot_instance_id STRING COMMENT '来源采购批次内部实例键，仅用于关联和唯一定位',
  purchase_receipt_id STRING COMMENT '来源采购入库记录ID',
  lineage_status STRING COMMENT '来源状态：CONFIRMED=已确认；PARTIAL=部分归属',
  source_change_id STRING COMMENT '产生该归属的批次变化记录ID',
  operation_type STRING COMMENT '当前这一跳标准批次变化类型：PURCHASE_RECEIPT、CROSS_WH_TRANSFER、INNER_WH_MOVE、INNER_WH_RELOT、INNER_WH_CONVERT、UNMAPPED',
  source_type_code STRING COMMENT '来源单据原始类型编码',
  source_type_name STRING COMMENT '来源单据原始类型名称',
  event_time TIMESTAMP(3) COMMENT '当前这一跳批次变化的业务事件时间',
  PRIMARY KEY (current_lot_instance_id, origin_lot_instance_id) NOT ENFORCED
)
COMMENT 'WMS 批次来源归属结果（MVP 三层展开）'
WITH (
  -- 全量结果规模较大，使用 16 个 bucket 提高写入并行度和分布均衡性。
  'bucket' = '16',
  'file.format' = 'parquet',
  'changelog-producer' = 'input'
);

-- 全量展开，仍只生成三层：根批次、LOTA→LOTB、LOTA→LOTC、LOTA→LOTD。
-- 根批次和三层结果合并为一次 INSERT，避免两个独立 Paimon Sink 和两次提交。
-- 仅投影 JOIN 必需字段，避免把 dwm_wms_lot_change 的无关列带入 shuffle。
INSERT INTO `paimon`.`default`.dws_wms_lot_origin_allocation (
  root_lot_raw, source_lot_raw, target_lot_raw, root_factory, source_factory, target_factory,
  root_warehouse, source_warehouse, target_warehouse, path, depth, allocated_qty,
  current_lot_instance_id, origin_lot_instance_id, purchase_receipt_id, lineage_status,
  source_change_id, operation_type, source_type_code, source_type_name, event_time
)
WITH
edges AS (
  SELECT
    parent_lot_instance_id,
    child_lot_instance_id,
    source_lot_raw,
    target_lot_raw,
    source_factory,
    target_factory,
    source_warehouse,
    target_warehouse,
    child_qty,
    change_id,
    operation_type,
    source_type_code,
    source_type_name,
    event_time
  FROM `paimon`.`default`.dwm_wms_lot_change
  WHERE is_lineage_edge = TRUE
    AND parent_lot_instance_id IS NOT NULL
    AND child_lot_instance_id IS NOT NULL
),
roots AS (
  SELECT
    child_lot_instance_id,
    target_lot_raw,
    change_id,
    child_qty,
    target_factory,
    target_warehouse,
    source_type_code,
    source_type_name,
    event_time
  FROM `paimon`.`default`.dwm_wms_lot_change
  WHERE operation_type = 'PURCHASE_RECEIPT'
    AND child_lot_instance_id IS NOT NULL
),
level_1 AS (
  SELECT e.child_lot_instance_id, e.source_lot_raw AS source_lot_raw,
         e.target_lot_raw AS target_lot_raw,
         r.child_lot_instance_id AS origin_id, r.target_lot_raw AS root_lot_raw,
         r.target_factory AS root_factory, e.source_factory AS source_factory,
         e.target_factory AS target_factory,
         r.target_warehouse AS root_warehouse, e.source_warehouse AS source_warehouse,
         e.target_warehouse AS target_warehouse,
       e.operation_type AS operation_type,
       r.change_id AS receipt_id, e.child_qty,
       CONCAT_WS(' → ', r.target_lot_raw, e.target_lot_raw) AS path,
       1 AS depth, e.change_id, e.source_type_code, e.source_type_name, e.event_time
  FROM edges e JOIN roots r ON e.parent_lot_instance_id = r.child_lot_instance_id
),
level_2 AS (
  SELECT e.child_lot_instance_id, e.source_lot_raw AS source_lot_raw,
         e.target_lot_raw AS target_lot_raw,
         l.origin_id, l.root_lot_raw, l.root_factory, e.source_factory,
         e.target_factory, l.root_warehouse, e.source_warehouse, e.target_warehouse,
         e.operation_type,
         l.receipt_id, e.child_qty,
         CONCAT_WS(' → ', l.path, e.target_lot_raw) AS path, 2 AS depth, e.change_id,
         e.source_type_code, e.source_type_name, e.event_time
  FROM edges e JOIN level_1 l ON e.parent_lot_instance_id = l.child_lot_instance_id
),
level_3 AS (
  SELECT e.child_lot_instance_id, e.source_lot_raw AS source_lot_raw,
         e.target_lot_raw AS target_lot_raw,
         l.origin_id, l.root_lot_raw, l.root_factory, e.source_factory,
         e.target_factory, l.root_warehouse, e.source_warehouse, e.target_warehouse,
         e.operation_type,
         l.receipt_id, e.child_qty,
         CONCAT_WS(' → ', l.path, e.target_lot_raw) AS path, 3 AS depth, e.change_id,
         e.source_type_code, e.source_type_name, e.event_time
  FROM edges e JOIN level_2 l ON e.parent_lot_instance_id = l.child_lot_instance_id
)
SELECT target_lot_raw, CAST(NULL AS STRING), target_lot_raw,
       target_factory, CAST(NULL AS STRING), target_factory,
       target_warehouse, CAST(NULL AS STRING), target_warehouse,
       target_lot_raw, 0, child_qty,
       child_lot_instance_id, child_lot_instance_id, change_id, 'CONFIRMED',
       change_id, 'PURCHASE_RECEIPT', source_type_code, source_type_name, event_time
FROM roots
UNION ALL
SELECT root_lot_raw, source_lot_raw, target_lot_raw, root_factory, source_factory, target_factory,
       root_warehouse, source_warehouse, target_warehouse, path, depth, child_qty,
       child_lot_instance_id, origin_id, receipt_id, 'CONFIRMED',
       change_id, operation_type, source_type_code, source_type_name, event_time FROM level_1
UNION ALL
SELECT root_lot_raw, source_lot_raw, target_lot_raw, root_factory, source_factory, target_factory,
       root_warehouse, source_warehouse, target_warehouse, path, depth, child_qty,
       child_lot_instance_id, origin_id, receipt_id, 'CONFIRMED',
       change_id, operation_type, source_type_code, source_type_name, event_time FROM level_2
UNION ALL
SELECT root_lot_raw, source_lot_raw, target_lot_raw, root_factory, source_factory, target_factory,
       root_warehouse, source_warehouse, target_warehouse, path, depth, child_qty,
       child_lot_instance_id, origin_id, receipt_id, 'CONFIRMED',
       change_id, operation_type, source_type_code, source_type_name, event_time FROM level_3;
