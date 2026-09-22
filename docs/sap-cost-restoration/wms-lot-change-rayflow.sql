-- RayFlow 作业：WMS 批次变化生成
-- 作业类型：Flink SQL / Batch
-- 当前 MVP 固定处理 2026 年 8 月：dt >= 20260801 且 dt < 20260901。
-- 说明：本作业只生成 dwm_wms_lot_change，不做递归来源展开。

SET 'execution.runtime-mode' = 'BATCH';

-- 定义测试和生产的 Paimon Catalog，读生产，写测试
${paimon-catalog}
${paimon-prod-catalog}

-- 测试环境一次性重建结果表，确保删除旧版非必要字段；生产环境不要执行此句。
DROP TABLE IF EXISTS `paimon`.`default`.dwm_wms_lot_change;

-- 结果表：一条 WMS 业务事件对应一条直接批次变化记录。
CREATE TABLE IF NOT EXISTS `paimon`.`default`.dwm_wms_lot_change (
  change_id STRING COMMENT '批次变化幂等键',
  operation_type STRING COMMENT '操作类型：PURCHASE_RECEIPT=采购入库建根；INNER_WH_MOVE=未命中明确转换类型且实例未变化的同仓移库；INNER_WH_RELOT=同仓重新编批号；INNER_WH_CONVERT=同仓形态/货主转换；CROSS_WH_TRANSFER=跨仓调拨；UNMAPPED=未配置的单据类型',
  source_type_code STRING COMMENT '来源单据原始类型编码',
  source_type_name STRING COMMENT '来源单据原始类型名称',
  is_lineage_edge BOOLEAN COMMENT '是否参与来源展开；批次不变的 MOVE 为 FALSE',
  parent_lot_instance_id STRING COMMENT '父批次实例键：货主|工厂|仓库|库存地点|物料|批次；采购入库为空',
  child_lot_instance_id STRING COMMENT '子批次实例键：货主|工厂|仓库|库存地点|物料|批次；单据号由 change_id 单独标识',
  source_lot_raw STRING COMMENT '原始来源批次号',
  target_lot_raw STRING COMMENT '原始目标批次号',
  primary_source_table STRING COMMENT '主来源表',
  source_document_no STRING COMMENT '来源单据号',
  source_document_line_no STRING COMMENT '来源单据行号',
  parent_material_code STRING COMMENT '父批次物料编码',
  child_material_code STRING COMMENT '子批次物料编码',
  parent_qty DECIMAL(20, 6) COMMENT '父批次数量',
  child_qty DECIMAL(20, 6) COMMENT '子批次数量',
  unit STRING COMMENT '数量单位',
  owner_code STRING COMMENT '货主编码',
  source_warehouse STRING COMMENT '来源仓库编码',
  target_warehouse STRING COMMENT '目标仓库编码',
  source_factory STRING COMMENT '来源工厂编码',
  target_factory STRING COMMENT '目标工厂编码',
  source_inventory_location STRING COMMENT '来源库存地点编码',
  target_inventory_location STRING COMMENT '目标库存地点编码',
  event_time TIMESTAMP(3) COMMENT '业务事件时间',
  PRIMARY KEY (change_id) NOT ENFORCED
) COMMENT 'WMS 批次直接变化明细，不保存递归展开结果'
WITH (
  'bucket' = '4',
  'file.format' = 'parquet',
  'changelog-producer' = 'input'
);

-- 1. 临时视图：采购入库事件
CREATE TEMPORARY VIEW v_receipt_event AS
SELECT
  CAST(receipt_no AS STRING) AS source_document_no,
  CAST(receipt_line_no AS STRING) AS source_document_line_no,
  CAST(to_batch AS STRING) AS target_lot_raw,
  CAST(sku AS STRING) AS material_code,
  CAST(qty_received AS DECIMAL(20, 6)) AS child_qty,
  CAST(uom AS STRING) AS unit,
  CAST(storer_code AS STRING) AS owner_code,
  CAST(warehouse_code AS STRING) AS warehouse_code,
  CAST(batch_attr_01_code AS STRING) AS target_factory,
  CAST(batch_attr_02_code AS STRING) AS target_inventory_location,
  CAST(order_type_code AS STRING) AS source_type_code,
  CAST(order_type_name AS STRING) AS source_type_name,
  CAST(COALESCE(order_date, created_date) AS TIMESTAMP(3)) AS event_time
FROM `paimon-prod`.`default`.dwd_wms_receipt_detail
WHERE 
  -- dt >= '20260801' AND dt < '20260901'
  COALESCE(order_type_code, '') NOT IN ('T2', '14')
  AND NULLIF(TRIM(to_batch), '') IS NOT NULL
  AND qty_received > 0;

-- 2. 临时视图：库内转移/同仓事件
CREATE TEMPORARY VIEW v_transfer_event AS
SELECT
  CAST(transfer_no AS STRING) AS source_document_no,
  CAST(transfer_line_no AS STRING) AS source_document_line_no,
  CAST(from_lot AS STRING) AS source_lot_raw,
  CAST(to_lot AS STRING) AS target_lot_raw,
  CAST(from_qty AS DECIMAL(20, 6)) AS parent_qty,
  CAST(to_qty AS DECIMAL(20, 6)) AS child_qty,
  CAST(from_sku AS STRING) AS parent_material_code,
  CAST(to_sku AS STRING) AS child_material_code,
  CAST(to_uom AS STRING) AS unit,
  CAST(from_storer_code AS STRING) AS owner_code,
  CAST(warehouse_code AS STRING) AS target_warehouse,
  CAST(from_lot_table01 AS STRING) AS source_factory,
  CAST(to_lot_table01 AS STRING) AS target_factory,
  CAST(from_lot_table02 AS STRING) AS source_inventory_location,
  CAST(to_lot_table02 AS STRING) AS target_inventory_location,
  CAST(effective_date AS TIMESTAMP(3)) AS event_time,
  CAST(doc_type_code AS STRING) AS source_type_code,
  CAST(doc_type_name AS STRING) AS source_type_name,
  CASE
    WHEN UPPER(COALESCE(doc_type_code, '')) = 'RELOT'
      OR UPPER(COALESCE(doc_type_name, '')) LIKE '%RELOT%' THEN 'INNER_WH_RELOT'
    WHEN doc_type_code IN ('XS', 'T3', 'STORER') THEN 'INNER_WH_CONVERT'
    WHEN TRIM(from_lot) = TRIM(to_lot) THEN 'INNER_WH_MOVE'
    ELSE 'UNMAPPED'
  END AS operation_type
FROM `paimon-prod`.`default`.dwd_wms_transfer_detail
WHERE 
  -- dt >= '20260801' AND dt < '20260901'
  status_code = '9'
  AND NULLIF(TRIM(from_lot), '') IS NOT NULL
  AND NULLIF(TRIM(to_lot), '') IS NOT NULL
  AND from_qty > 0 AND to_qty > 0;

-- 3. 临时视图：跨仓调拨事件
CREATE TEMPORARY VIEW v_cross_wh_transfer_event AS
SELECT
  CAST(pd.order_no AS STRING)             AS source_document_no,
  CAST(pd.order_line_no AS STRING)        AS source_document_line_no,
  CAST(pd.wms_lots AS STRING)             AS source_lot_raw,         -- 取 WMS 内部批号
  CAST(pd.qty AS DECIMAL(20, 6))          AS parent_qty,
  CAST(pd.sku AS STRING)                  AS parent_material_code,
  CAST(pd.storer_code AS STRING)          AS owner_code,
  CAST(pd.warehouse_code AS STRING)       AS source_warehouse,
  CAST(pd.factory_code AS STRING)         AS source_factory,
  CAST(pd.storage_loc_code AS STRING)     AS source_inventory_location,
  CAST(pd.order_type_code AS STRING)      AS source_type_code,
  CAST(pd.order_type_name AS STRING)      AS source_type_name,
  CAST(pd.container_no AS STRING)         AS pick_container_no,
  CAST(rd.to_batch AS STRING)             AS target_lot_raw,
  CAST(rd.qty_received AS DECIMAL(20, 6)) AS child_qty,
  CAST(rd.sku AS STRING)                  AS child_material_code,
  CAST(rd.warehouse_code AS STRING)       AS target_warehouse,
  CAST(rd.batch_attr_01_code AS STRING)   AS target_factory,
  CAST(rd.batch_attr_02_code AS STRING)   AS target_inventory_location,
  CAST(rd.uom AS STRING)                  AS unit,
  CAST(COALESCE(rd.order_date, rd.created_date) AS TIMESTAMP(3)) AS event_time
FROM `paimon-prod`.`default`.dwd_wms_pick_detail pd
JOIN `paimon-prod`.`default`.dwd_wms_receipt_detail rd
  ON  rd.wms_transfer_no = pd.order_no
  AND rd.to_box_no       = pd.container_no
  AND rd.qty_received > 0
WHERE pd.order_type_code = 'T1'
  -- AND pd.dt >= '20260801' AND pd.dt < '20260901'
  -- AND rd.dt >= '20260801' AND rd.dt < '20260901'
  AND NULLIF(TRIM(pd.wms_lots), '') IS NOT NULL
  AND NULLIF(TRIM(rd.to_batch), '') IS NOT NULL
  AND pd.qty > 0;

-- 4. 单一 INSERT INTO 写入目标表（通过 UNION ALL 汇聚三个来源）
INSERT INTO `paimon`.`default`.dwm_wms_lot_change (
  change_id, operation_type, source_type_code, source_type_name,
  is_lineage_edge, parent_lot_instance_id, child_lot_instance_id, source_lot_raw,
  target_lot_raw, primary_source_table,
  source_document_no, source_document_line_no, parent_material_code,
  child_material_code, parent_qty, child_qty, unit, owner_code,
  source_warehouse, target_warehouse, source_factory, target_factory, source_inventory_location, target_inventory_location,
  event_time
)
-- 分支 1：采购入库（建根）
SELECT
  CAST(SHA2(CONCAT_WS('|', 'RECEIPT', source_document_no, source_document_line_no, target_lot_raw), 256) AS STRING) AS change_id,
  'PURCHASE_RECEIPT' AS operation_type, 
  source_type_code, 
  source_type_name, 
  TRUE AS is_lineage_edge,
  CAST(NULL AS STRING) AS parent_lot_instance_id,
  CONCAT_WS('|', COALESCE(owner_code, ''), COALESCE(target_factory, ''), COALESCE(warehouse_code, ''),
            COALESCE(target_inventory_location, ''), COALESCE(material_code, ''), COALESCE(target_lot_raw, '')) AS child_lot_instance_id,
  CAST(NULL AS STRING) AS source_lot_raw, 
  target_lot_raw, 
  'dwd_wms_receipt_detail' AS primary_source_table,
  source_document_no, 
  source_document_line_no,
  material_code AS parent_material_code, 
  material_code AS child_material_code, 
  CAST(NULL AS DECIMAL(20, 6)) AS parent_qty, 
  child_qty, 
  unit,
  owner_code, 
  CAST(NULL AS STRING) AS source_warehouse, 
  warehouse_code AS target_warehouse, 
  CAST(NULL AS STRING) AS source_factory, 
  target_factory,
  CAST(NULL AS STRING) AS source_inventory_location, 
  target_inventory_location, 
  event_time
FROM v_receipt_event

UNION ALL

-- 分支 2：库内转移 / 同仓流转
SELECT
  CAST(SHA2(CONCAT_WS('|', 'WMS_CHANGE', source_document_no, source_document_line_no, source_lot_raw, target_lot_raw), 256) AS STRING) AS change_id,
  operation_type, 
  source_type_code, 
  source_type_name,
  -- 类型优先于裸批次号判断；同批次号但实例属性发生变化时仍保留血缘边。
  operation_type IN ('INNER_WH_RELOT', 'INNER_WH_CONVERT')
    AND CONCAT_WS('|', COALESCE(owner_code, ''), COALESCE(source_factory, ''), COALESCE(target_warehouse, ''),
                  COALESCE(source_inventory_location, ''), COALESCE(parent_material_code, ''), COALESCE(source_lot_raw, ''))
      <> CONCAT_WS('|', COALESCE(owner_code, ''), COALESCE(target_factory, ''), COALESCE(target_warehouse, ''),
                   COALESCE(target_inventory_location, ''), COALESCE(child_material_code, ''), COALESCE(target_lot_raw, '')) AS is_lineage_edge,
  CONCAT_WS('|', COALESCE(owner_code, ''), COALESCE(source_factory, ''), COALESCE(target_warehouse, ''),
            COALESCE(source_inventory_location, ''), COALESCE(parent_material_code, ''), COALESCE(source_lot_raw, '')) AS parent_lot_instance_id,
  CONCAT_WS('|', COALESCE(owner_code, ''), COALESCE(target_factory, ''), COALESCE(target_warehouse, ''),
            COALESCE(target_inventory_location, ''), COALESCE(child_material_code, ''), COALESCE(target_lot_raw, '')) AS child_lot_instance_id,
  source_lot_raw, 
  target_lot_raw, 
  'dwd_wms_transfer_detail' AS primary_source_table,
  source_document_no, 
  source_document_line_no,
  parent_material_code, 
  child_material_code, 
  parent_qty, 
  child_qty, 
  unit,
  owner_code, 
  target_warehouse AS source_warehouse, 
  target_warehouse, 
  source_factory, 
  target_factory,
  source_inventory_location, 
  target_inventory_location, 
  event_time
FROM v_transfer_event

UNION ALL

-- 分支 3：跨仓调拨
SELECT
  CAST(SHA2(CONCAT_WS('|', 'CROSS_WH_TRANSFER', source_document_no, source_document_line_no, source_lot_raw, target_lot_raw, pick_container_no), 256) AS STRING) AS change_id,
  'CROSS_WH_TRANSFER' AS operation_type, 
  source_type_code, 
  source_type_name, 
  TRUE AS is_lineage_edge,
  CONCAT_WS('|', COALESCE(owner_code, ''), COALESCE(source_factory, ''), COALESCE(source_warehouse, ''),
            COALESCE(source_inventory_location, ''), COALESCE(parent_material_code, ''), COALESCE(source_lot_raw, '')) AS parent_lot_instance_id,
  CONCAT_WS('|', COALESCE(owner_code, ''), COALESCE(target_factory, ''), COALESCE(target_warehouse, ''),
            COALESCE(target_inventory_location, ''), COALESCE(child_material_code, ''), COALESCE(target_lot_raw, '')) AS child_lot_instance_id,
  source_lot_raw, 
  target_lot_raw, 
  'dwd_wms_pick_detail,dwd_wms_receipt_detail' AS primary_source_table,
  source_document_no, 
  source_document_line_no,
  parent_material_code, 
  child_material_code, 
  parent_qty, 
  child_qty, 
  unit,
  owner_code, 
  source_warehouse, 
  target_warehouse, 
  source_factory, 
  target_factory,
  source_inventory_location, 
  target_inventory_location, 
  event_time
FROM v_cross_wh_transfer_event;
