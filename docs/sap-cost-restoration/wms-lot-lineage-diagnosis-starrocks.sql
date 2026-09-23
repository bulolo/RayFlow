-- StarRocks：目标批次血缘诊断（非生产写入作业）
-- 用途：从目标批次实例向上检查最多 6 层，定位采购根、断链和实例键不一致。
-- 说明：本脚本只查询 dwm_wms_lot_change，不创建或修改表。
-- 使用：替换 target_instances 中的目标实例；实例键必须使用完整的
-- owner|factory|warehouse|inventory_location|material|lot 格式，不能只填批次号。

WITH
target_instances AS (
  SELECT '请替换为目标批次实例键' AS target_lot_instance_id
),
edges AS (
  SELECT DISTINCT
    parent_lot_instance_id,
    child_lot_instance_id,
    source_lot_raw,
    target_lot_raw,
    source_factory,
    target_factory,
    source_warehouse,
    target_warehouse,
    operation_type,
    source_type_code,
    source_type_name,
    change_id,
    event_time
  FROM `paimon`.`default`.dwm_wms_lot_change
  WHERE is_lineage_edge = TRUE
    AND parent_lot_instance_id IS NOT NULL
    AND child_lot_instance_id IS NOT NULL
),
roots AS (
  SELECT DISTINCT
    child_lot_instance_id,
    target_lot_raw,
    target_factory,
    target_warehouse,
    change_id AS purchase_receipt_change_id,
    event_time
  FROM `paimon`.`default`.dwm_wms_lot_change
  WHERE operation_type = 'PURCHASE_RECEIPT'
    AND child_lot_instance_id IS NOT NULL
),
up_1 AS (
  SELECT t.target_lot_instance_id AS target_instance_id,
         e.parent_lot_instance_id AS ancestor_instance_id,
         e.source_lot_raw AS ancestor_lot_raw,
         e.source_factory AS ancestor_factory,
         e.source_warehouse AS ancestor_warehouse,
         e.target_lot_raw AS from_lot_raw,
         e.operation_type, e.source_type_code, e.source_type_name,
         e.change_id, e.event_time, 1 AS hop
  FROM target_instances t
  JOIN edges e ON e.child_lot_instance_id = t.target_lot_instance_id
),
up_2 AS (
  SELECT u.target_instance_id,
         e.parent_lot_instance_id AS ancestor_instance_id,
         e.source_lot_raw AS ancestor_lot_raw,
         e.source_factory AS ancestor_factory,
         e.source_warehouse AS ancestor_warehouse,
         e.target_lot_raw AS from_lot_raw,
         e.operation_type, e.source_type_code, e.source_type_name,
         e.change_id, e.event_time, 2 AS hop
  FROM up_1 u JOIN edges e ON e.child_lot_instance_id = u.ancestor_instance_id
),
up_3 AS (
  SELECT u.target_instance_id,
         e.parent_lot_instance_id AS ancestor_instance_id,
         e.source_lot_raw AS ancestor_lot_raw,
         e.source_factory AS ancestor_factory,
         e.source_warehouse AS ancestor_warehouse,
         e.target_lot_raw AS from_lot_raw,
         e.operation_type, e.source_type_code, e.source_type_name,
         e.change_id, e.event_time, 3 AS hop
  FROM up_2 u JOIN edges e ON e.child_lot_instance_id = u.ancestor_instance_id
),
up_4 AS (
  SELECT u.target_instance_id,
         e.parent_lot_instance_id AS ancestor_instance_id,
         e.source_lot_raw AS ancestor_lot_raw,
         e.source_factory AS ancestor_factory,
         e.source_warehouse AS ancestor_warehouse,
         e.target_lot_raw AS from_lot_raw,
         e.operation_type, e.source_type_code, e.source_type_name,
         e.change_id, e.event_time, 4 AS hop
  FROM up_3 u JOIN edges e ON e.child_lot_instance_id = u.ancestor_instance_id
),
up_5 AS (
  SELECT u.target_instance_id,
         e.parent_lot_instance_id AS ancestor_instance_id,
         e.source_lot_raw AS ancestor_lot_raw,
         e.source_factory AS ancestor_factory,
         e.source_warehouse AS ancestor_warehouse,
         e.target_lot_raw AS from_lot_raw,
         e.operation_type, e.source_type_code, e.source_type_name,
         e.change_id, e.event_time, 5 AS hop
  FROM up_4 u JOIN edges e ON e.child_lot_instance_id = u.ancestor_instance_id
),
up_6 AS (
  SELECT u.target_instance_id,
         e.parent_lot_instance_id AS ancestor_instance_id,
         e.source_lot_raw AS ancestor_lot_raw,
         e.source_factory AS ancestor_factory,
         e.source_warehouse AS ancestor_warehouse,
         e.target_lot_raw AS from_lot_raw,
         e.operation_type, e.source_type_code, e.source_type_name,
         e.change_id, e.event_time, 6 AS hop
  FROM up_5 u JOIN edges e ON e.child_lot_instance_id = u.ancestor_instance_id
),
ancestors AS (
  SELECT * FROM up_1
  UNION ALL SELECT * FROM up_2
  UNION ALL SELECT * FROM up_3
  UNION ALL SELECT * FROM up_4
  UNION ALL SELECT * FROM up_5
  UNION ALL SELECT * FROM up_6
)
SELECT
  a.target_instance_id,
  a.hop,
  a.ancestor_instance_id,
  a.ancestor_lot_raw,
  a.ancestor_factory,
  a.ancestor_warehouse,
  a.operation_type,
  a.source_type_code,
  a.source_type_name,
  a.change_id,
  a.event_time,
  r.child_lot_instance_id AS exact_root_instance_id,
  r.purchase_receipt_change_id,
  CASE
    WHEN a.ancestor_instance_id = a.target_instance_id THEN 'CYCLE'
    WHEN r.child_lot_instance_id IS NOT NULL THEN 'CONFIRMED_PURCHASE_ROOT'
    WHEN same_raw.child_lot_instance_id IS NOT NULL
      AND (COALESCE(same_raw.target_factory, '') <> COALESCE(a.ancestor_factory, '')
        OR COALESCE(same_raw.target_warehouse, '') <> COALESCE(a.ancestor_warehouse, ''))
      THEN 'CROSS_WAREHOUSE_OR_ATTRIBUTE_BREAK'
    WHEN same_raw.child_lot_instance_id IS NOT NULL THEN 'INSTANCE_KEY_MISMATCH'
    ELSE 'CHAIN_WITHOUT_PURCHASE_ROOT'
  END AS diagnosis_status,
  CASE
    WHEN a.ancestor_instance_id = a.target_instance_id
      THEN '向上追溯时再次回到目标实例，检测到循环边；该边不应写入确认血缘结果'
    WHEN r.child_lot_instance_id IS NOT NULL
      THEN '找到相同 child_lot_instance_id 的采购入库根记录'
    WHEN same_raw.child_lot_instance_id IS NOT NULL
      THEN CONCAT('存在相同批次号的采购根，但实例属性不同；候选根实例=', same_raw.child_lot_instance_id)
    ELSE '沿直接变化边向上未找到采购根，可能是历史缺失或链路断开'
  END AS diagnosis_detail
FROM ancestors a
LEFT JOIN roots r
  ON r.child_lot_instance_id = a.ancestor_instance_id
LEFT JOIN roots same_raw
  ON same_raw.target_lot_raw = a.ancestor_lot_raw
ORDER BY a.target_instance_id, a.hop, a.ancestor_instance_id;

-- 只按裸批次号查询时，先找出候选实例，避免跨仓误关联：
-- SELECT DISTINCT child_lot_instance_id, target_factory, target_warehouse
-- FROM `paimon`.`default`.dwm_wms_lot_change
-- WHERE target_lot_raw = '0000178897';

-- 查询一个目标实例是否已经写入确认血缘结果：
-- SELECT *
-- FROM `paimon`.`default`.dws_wms_lot_origin_allocation
-- WHERE current_lot_instance_id = '请替换为目标批次实例键';
