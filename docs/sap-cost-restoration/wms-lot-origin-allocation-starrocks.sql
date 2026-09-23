-- StarRocks 4.1.x：WMS 批次来源归属异步物化视图
-- 用途：在 StarRocks 中递归生成 WMS 批次来源归属结果。
-- 结果：在 StarRocks 内生成物化视图，递归展开到没有新节点为止。
-- 递归深度：业务上不固定层数；1000 仅用于防止脏数据环路导致无限执行。
-- 刷新方式：Paimon 外部表物化视图使用手动或固定周期刷新，不依赖数据变更自动触发。
-- 前提：StarRocks 4.1.x，且已启用 Paimon Catalog 和 Recursive CTE。
-- 参考文档：https://docs.starrocks.io/zh/docs/sql-reference/sql-statements/table_bucket_part_index/SELECT/SELECT_CTE/

-- 目标 StarRocks 数据库按实际环境替换；这里使用当前数据库。
-- 已存在时保留现有物化视图，避免重复执行脚本先删除结果。
CREATE MATERIALIZED VIEW IF NOT EXISTS dws_wms_lot_origin_allocation_mv
COMMENT 'WMS 批次来源归属递归结果（StarRocks 4.1.x）'
DISTRIBUTED BY HASH(current_lot_instance_id, origin_lot_instance_id) BUCKETS 16
REFRESH MANUAL
PROPERTIES (
  "enable_query_rewrite" = "false",
  "session.enable_recursive_cte" = "true",
  "session.recursive_cte_max_depth" = "1000"
)
AS
WITH RECURSIVE lineage (
  root_lot_raw,
  source_lot_raw,
  target_lot_raw,
  root_factory,
  source_factory,
  target_factory,
  root_warehouse,
  source_warehouse,
  target_warehouse,
  path,
  depth,
  allocated_qty,
  current_lot_instance_id,
  origin_lot_instance_id,
  purchase_receipt_change_id,
  lineage_status,
  source_change_id,
  operation_type,
  source_type_code,
  source_type_name,
  event_time,
  visited_ids
) AS (
  SELECT
    c.target_lot_raw,
    CAST(NULL AS STRING),
    c.target_lot_raw,
    c.target_factory,
    CAST(NULL AS STRING),
    c.target_factory,
    c.target_warehouse,
    CAST(NULL AS STRING),
    c.target_warehouse,
    c.target_lot_raw,
    CAST(0 AS INT),
    c.child_qty,
    c.child_lot_instance_id,
    c.child_lot_instance_id,
    c.change_id,
    'CONFIRMED',
    c.change_id,
    c.operation_type,
    c.source_type_code,
    c.source_type_name,
    c.event_time,
    CONCAT('|', c.child_lot_instance_id, '|')
  FROM `paimon`.`default`.dwm_wms_lot_change c
  WHERE c.operation_type = 'PURCHASE_RECEIPT'

  UNION ALL

  SELECT
    l.root_lot_raw,
    e.source_lot_raw,
    e.target_lot_raw,
    l.root_factory,
    e.source_factory,
    e.target_factory,
    l.root_warehouse,
    e.source_warehouse,
    e.target_warehouse,
    CONCAT(l.path, ' → ', e.target_lot_raw),
    l.depth + 1,
    e.child_qty,
    e.child_lot_instance_id,
    l.origin_lot_instance_id,
    l.purchase_receipt_change_id,
    'CONFIRMED',
    e.change_id,
    e.operation_type,
    e.source_type_code,
    e.source_type_name,
    e.event_time,
    CONCAT(l.visited_ids, e.child_lot_instance_id, '|')
  FROM lineage l
  JOIN `paimon`.`default`.dwm_wms_lot_change e
    ON e.parent_lot_instance_id = l.current_lot_instance_id
   AND e.is_lineage_edge = TRUE
  WHERE l.depth < 1000
    AND LOCATE(CONCAT('|', e.child_lot_instance_id, '|'), l.visited_ids) = 0
)
SELECT
  root_lot_raw,
  source_lot_raw,
  target_lot_raw,
  root_factory,
  source_factory,
  target_factory,
  root_warehouse,
  source_warehouse,
  target_warehouse,
  path,
  depth,
  allocated_qty,
  current_lot_instance_id,
  origin_lot_instance_id,
  purchase_receipt_change_id,
  lineage_status,
  source_change_id,
  operation_type,
  source_type_code,
  source_type_name,
  event_time
FROM lineage;

-- 物化视图创建完成后单独执行刷新，避免 CREATE 的异步提交与 REFRESH 竞态：
-- REFRESH MATERIALIZED VIEW dws_wms_lot_origin_allocation_mv WITH SYNC MODE;

-- 查看物化视图状态：
-- SHOW MATERIALIZED VIEWS WHERE NAME = 'dws_wms_lot_origin_allocation_mv';

-- 查询最终结果：
-- SELECT * FROM dws_wms_lot_origin_allocation_mv;
