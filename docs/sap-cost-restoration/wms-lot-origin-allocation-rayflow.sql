-- RayFlow 作业：WMS 批次来源归属生成（MVP）
-- 作业类型：Flink SQL / Batch
-- 说明：读取 dwm_wms_lot_change，按层展开采购根批次来源。
-- MVP 范围：暂时展开 10 层，根批次 depth=0，目标批次 depth=1～10。
-- 第 11 层及更深层级暂不生成；后续如需无限层级，再单独改为多轮展开方案。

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
  purchase_receipt_change_id STRING COMMENT '来源采购入库事件的 change_id，不是业务采购单号',
  lineage_status STRING COMMENT '来源状态：CONFIRMED=已确认；PARTIAL=部分归属',
  source_change_id STRING COMMENT '产生该归属的批次变化记录ID',
  operation_type STRING COMMENT '当前这一跳标准操作类型',
  source_type_code STRING COMMENT '来源单据原始类型编码',
  source_type_name STRING COMMENT '来源单据原始类型名称',
  event_time TIMESTAMP(3) COMMENT '当前这一跳批次变化的业务事件时间',
  PRIMARY KEY (current_lot_instance_id, origin_lot_instance_id) NOT ENFORCED
)
COMMENT 'WMS 批次来源归属结果（MVP 十层展开）'
WITH (
  -- 全量结果规模较大，使用 16 个 bucket 提高写入并行度和分布均衡性。
  'bucket' = '16',
  'file.format' = 'parquet',
  'changelog-producer' = 'input'
);

-- 全量展开，生成十层：根批次以及根到第 1～10 层目标批次的关系。
-- 根批次和十层结果合并为一次 INSERT，避免多个独立 Paimon Sink 和多次提交。
-- 仅投影 JOIN 必需字段，避免把 dwm_wms_lot_change 的无关列带入 shuffle。
-- 每层携带 visited_ids，禁止同一实例在同一路径中重复出现，避免循环边覆盖根记录。
INSERT INTO `paimon`.`default`.dws_wms_lot_origin_allocation (
  root_lot_raw, source_lot_raw, target_lot_raw, root_factory, source_factory, target_factory,
  root_warehouse, source_warehouse, target_warehouse, path, depth, allocated_qty,
  current_lot_instance_id, origin_lot_instance_id, purchase_receipt_change_id, lineage_status,
  source_change_id, operation_type, source_type_code, source_type_name, event_time
)
WITH
edge_candidates AS (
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
    event_time,
    ROW_NUMBER() OVER (
      PARTITION BY parent_lot_instance_id, child_lot_instance_id
      ORDER BY event_time DESC, change_id DESC
    ) AS edge_rn
  FROM `paimon`.`default`.dwm_wms_lot_change
  WHERE is_lineage_edge = TRUE
    AND parent_lot_instance_id IS NOT NULL
    AND child_lot_instance_id IS NOT NULL
),
-- 同一父子实例可能对应多条历史事件。血缘关系表按实例关系去重，
-- 这里只保留一条代表事件，避免多层 JOIN 产生乘法级数据放大；原始事件仍保留在 dwm 表。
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
  FROM edge_candidates
  WHERE edge_rn = 1
),
root_candidates AS (
  SELECT
    child_lot_instance_id,
    target_lot_raw,
    change_id,
    child_qty,
    target_factory,
    target_warehouse,
    source_type_code,
    source_type_name,
    event_time,
    ROW_NUMBER() OVER (
      PARTITION BY child_lot_instance_id
      ORDER BY event_time DESC, change_id DESC
    ) AS root_rn
  FROM `paimon`.`default`.dwm_wms_lot_change
  WHERE operation_type = 'PURCHASE_RECEIPT'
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
  FROM root_candidates
  WHERE root_rn = 1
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
       r.change_id AS receipt_change_id, e.child_qty,
       CONCAT_WS(' → ', r.target_lot_raw, e.target_lot_raw) AS path,
       1 AS depth, e.change_id, e.source_type_code, e.source_type_name, e.event_time,
       CONCAT('|', r.child_lot_instance_id, '|', e.child_lot_instance_id, '|') AS visited_ids
  FROM edges e JOIN roots r ON e.parent_lot_instance_id = r.child_lot_instance_id
  WHERE LOCATE(CONCAT('|', e.child_lot_instance_id, '|'), CONCAT('|', r.child_lot_instance_id, '|')) = 0
),
level_2 AS (
  SELECT e.child_lot_instance_id, e.source_lot_raw AS source_lot_raw,
         e.target_lot_raw AS target_lot_raw,
         l.origin_id, l.root_lot_raw, l.root_factory, e.source_factory,
         e.target_factory, l.root_warehouse, e.source_warehouse, e.target_warehouse,
         e.operation_type,
         l.receipt_change_id, e.child_qty,
         CONCAT_WS(' → ', l.path, e.target_lot_raw) AS path, 2 AS depth, e.change_id,
         e.source_type_code, e.source_type_name, e.event_time,
         CONCAT(l.visited_ids, e.child_lot_instance_id, '|') AS visited_ids
  FROM edges e JOIN level_1 l ON e.parent_lot_instance_id = l.child_lot_instance_id
  WHERE LOCATE(CONCAT('|', e.child_lot_instance_id, '|'), l.visited_ids) = 0
),
level_3 AS (
  SELECT e.child_lot_instance_id, e.source_lot_raw AS source_lot_raw,
         e.target_lot_raw AS target_lot_raw,
         l.origin_id, l.root_lot_raw, l.root_factory, e.source_factory,
         e.target_factory, l.root_warehouse, e.source_warehouse, e.target_warehouse,
         e.operation_type,
         l.receipt_change_id, e.child_qty,
         CONCAT_WS(' → ', l.path, e.target_lot_raw) AS path, 3 AS depth, e.change_id,
         e.source_type_code, e.source_type_name, e.event_time,
         CONCAT(l.visited_ids, e.child_lot_instance_id, '|') AS visited_ids
  FROM edges e JOIN level_2 l ON e.parent_lot_instance_id = l.child_lot_instance_id
  WHERE LOCATE(CONCAT('|', e.child_lot_instance_id, '|'), l.visited_ids) = 0
),
level_4 AS (
  SELECT e.child_lot_instance_id, e.source_lot_raw AS source_lot_raw,
         e.target_lot_raw AS target_lot_raw,
         l.origin_id, l.root_lot_raw, l.root_factory, e.source_factory,
         e.target_factory, l.root_warehouse, e.source_warehouse, e.target_warehouse,
         e.operation_type,
         l.receipt_change_id, e.child_qty,
         CONCAT_WS(' → ', l.path, e.target_lot_raw) AS path, 4 AS depth, e.change_id,
         e.source_type_code, e.source_type_name, e.event_time,
         CONCAT(l.visited_ids, e.child_lot_instance_id, '|') AS visited_ids
  FROM edges e JOIN level_3 l ON e.parent_lot_instance_id = l.child_lot_instance_id
  WHERE LOCATE(CONCAT('|', e.child_lot_instance_id, '|'), l.visited_ids) = 0
),
level_5 AS (
  SELECT e.child_lot_instance_id, e.source_lot_raw AS source_lot_raw,
         e.target_lot_raw AS target_lot_raw,
         l.origin_id, l.root_lot_raw, l.root_factory, e.source_factory,
         e.target_factory, l.root_warehouse, e.source_warehouse, e.target_warehouse,
         e.operation_type,
         l.receipt_change_id, e.child_qty,
         CONCAT_WS(' → ', l.path, e.target_lot_raw) AS path, 5 AS depth, e.change_id,
         e.source_type_code, e.source_type_name, e.event_time,
         CONCAT(l.visited_ids, e.child_lot_instance_id, '|') AS visited_ids
  FROM edges e JOIN level_4 l ON e.parent_lot_instance_id = l.child_lot_instance_id
  WHERE LOCATE(CONCAT('|', e.child_lot_instance_id, '|'), l.visited_ids) = 0
),
level_6 AS (
  SELECT e.child_lot_instance_id, e.source_lot_raw AS source_lot_raw,
         e.target_lot_raw AS target_lot_raw,
         l.origin_id, l.root_lot_raw, l.root_factory, e.source_factory,
         e.target_factory, l.root_warehouse, e.source_warehouse, e.target_warehouse,
         e.operation_type,
         l.receipt_change_id, e.child_qty,
         CONCAT_WS(' → ', l.path, e.target_lot_raw) AS path, 6 AS depth, e.change_id,
         e.source_type_code, e.source_type_name, e.event_time,
         CONCAT(l.visited_ids, e.child_lot_instance_id, '|') AS visited_ids
  FROM edges e JOIN level_5 l ON e.parent_lot_instance_id = l.child_lot_instance_id
  WHERE LOCATE(CONCAT('|', e.child_lot_instance_id, '|'), l.visited_ids) = 0
),
level_7 AS (
  SELECT e.child_lot_instance_id, e.source_lot_raw AS source_lot_raw,
         e.target_lot_raw AS target_lot_raw,
         l.origin_id, l.root_lot_raw, l.root_factory, e.source_factory,
         e.target_factory, l.root_warehouse, e.source_warehouse, e.target_warehouse,
         e.operation_type,
         l.receipt_change_id, e.child_qty,
         CONCAT_WS(' → ', l.path, e.target_lot_raw) AS path, 7 AS depth, e.change_id,
         e.source_type_code, e.source_type_name, e.event_time,
         CONCAT(l.visited_ids, e.child_lot_instance_id, '|') AS visited_ids
  FROM edges e JOIN level_6 l ON e.parent_lot_instance_id = l.child_lot_instance_id
  WHERE LOCATE(CONCAT('|', e.child_lot_instance_id, '|'), l.visited_ids) = 0
),
level_8 AS (
  SELECT e.child_lot_instance_id, e.source_lot_raw AS source_lot_raw,
         e.target_lot_raw AS target_lot_raw,
         l.origin_id, l.root_lot_raw, l.root_factory, e.source_factory,
         e.target_factory, l.root_warehouse, e.source_warehouse, e.target_warehouse,
         e.operation_type,
         l.receipt_change_id, e.child_qty,
         CONCAT_WS(' → ', l.path, e.target_lot_raw) AS path, 8 AS depth, e.change_id,
         e.source_type_code, e.source_type_name, e.event_time,
         CONCAT(l.visited_ids, e.child_lot_instance_id, '|') AS visited_ids
  FROM edges e JOIN level_7 l ON e.parent_lot_instance_id = l.child_lot_instance_id
  WHERE LOCATE(CONCAT('|', e.child_lot_instance_id, '|'), l.visited_ids) = 0
),
level_9 AS (
  SELECT e.child_lot_instance_id, e.source_lot_raw AS source_lot_raw,
         e.target_lot_raw AS target_lot_raw,
         l.origin_id, l.root_lot_raw, l.root_factory, e.source_factory,
         e.target_factory, l.root_warehouse, e.source_warehouse, e.target_warehouse,
         e.operation_type,
         l.receipt_change_id, e.child_qty,
         CONCAT_WS(' → ', l.path, e.target_lot_raw) AS path, 9 AS depth, e.change_id,
         e.source_type_code, e.source_type_name, e.event_time,
         CONCAT(l.visited_ids, e.child_lot_instance_id, '|') AS visited_ids
  FROM edges e JOIN level_8 l ON e.parent_lot_instance_id = l.child_lot_instance_id
  WHERE LOCATE(CONCAT('|', e.child_lot_instance_id, '|'), l.visited_ids) = 0
),
level_10 AS (
  SELECT e.child_lot_instance_id, e.source_lot_raw AS source_lot_raw,
         e.target_lot_raw AS target_lot_raw,
         l.origin_id, l.root_lot_raw, l.root_factory, e.source_factory,
         e.target_factory, l.root_warehouse, e.source_warehouse, e.target_warehouse,
         e.operation_type,
         l.receipt_change_id, e.child_qty,
         CONCAT_WS(' → ', l.path, e.target_lot_raw) AS path, 10 AS depth, e.change_id,
         e.source_type_code, e.source_type_name, e.event_time,
         CONCAT(l.visited_ids, e.child_lot_instance_id, '|') AS visited_ids
  FROM edges e JOIN level_9 l ON e.parent_lot_instance_id = l.child_lot_instance_id
  WHERE LOCATE(CONCAT('|', e.child_lot_instance_id, '|'), l.visited_ids) = 0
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
       child_lot_instance_id, origin_id, receipt_change_id, 'CONFIRMED',
       change_id, operation_type, source_type_code, source_type_name, event_time FROM level_1
UNION ALL
SELECT root_lot_raw, source_lot_raw, target_lot_raw, root_factory, source_factory, target_factory,
       root_warehouse, source_warehouse, target_warehouse, path, depth, child_qty,
       child_lot_instance_id, origin_id, receipt_change_id, 'CONFIRMED',
       change_id, operation_type, source_type_code, source_type_name, event_time FROM level_2
UNION ALL
SELECT root_lot_raw, source_lot_raw, target_lot_raw, root_factory, source_factory, target_factory,
       root_warehouse, source_warehouse, target_warehouse, path, depth, child_qty,
       child_lot_instance_id, origin_id, receipt_change_id, 'CONFIRMED',
       change_id, operation_type, source_type_code, source_type_name, event_time FROM level_3
UNION ALL
SELECT root_lot_raw, source_lot_raw, target_lot_raw, root_factory, source_factory, target_factory,
       root_warehouse, source_warehouse, target_warehouse, path, depth, child_qty,
       child_lot_instance_id, origin_id, receipt_change_id, 'CONFIRMED',
       change_id, operation_type, source_type_code, source_type_name, event_time FROM level_4
UNION ALL
SELECT root_lot_raw, source_lot_raw, target_lot_raw, root_factory, source_factory, target_factory,
       root_warehouse, source_warehouse, target_warehouse, path, depth, child_qty,
       child_lot_instance_id, origin_id, receipt_change_id, 'CONFIRMED',
       change_id, operation_type, source_type_code, source_type_name, event_time FROM level_5
UNION ALL
SELECT root_lot_raw, source_lot_raw, target_lot_raw, root_factory, source_factory, target_factory,
       root_warehouse, source_warehouse, target_warehouse, path, depth, child_qty,
       child_lot_instance_id, origin_id, receipt_change_id, 'CONFIRMED',
       change_id, operation_type, source_type_code, source_type_name, event_time FROM level_6
UNION ALL
SELECT root_lot_raw, source_lot_raw, target_lot_raw, root_factory, source_factory, target_factory,
       root_warehouse, source_warehouse, target_warehouse, path, depth, child_qty,
       child_lot_instance_id, origin_id, receipt_change_id, 'CONFIRMED',
       change_id, operation_type, source_type_code, source_type_name, event_time FROM level_7
UNION ALL
SELECT root_lot_raw, source_lot_raw, target_lot_raw, root_factory, source_factory, target_factory,
       root_warehouse, source_warehouse, target_warehouse, path, depth, child_qty,
       child_lot_instance_id, origin_id, receipt_change_id, 'CONFIRMED',
       change_id, operation_type, source_type_code, source_type_name, event_time FROM level_8
UNION ALL
SELECT root_lot_raw, source_lot_raw, target_lot_raw, root_factory, source_factory, target_factory,
       root_warehouse, source_warehouse, target_warehouse, path, depth, child_qty,
       child_lot_instance_id, origin_id, receipt_change_id, 'CONFIRMED',
       change_id, operation_type, source_type_code, source_type_name, event_time FROM level_9
UNION ALL
SELECT root_lot_raw, source_lot_raw, target_lot_raw, root_factory, source_factory, target_factory,
       root_warehouse, source_warehouse, target_warehouse, path, depth, child_qty,
       child_lot_instance_id, origin_id, receipt_change_id, 'CONFIRMED',
       change_id, operation_type, source_type_code, source_type_name, event_time FROM level_10;
