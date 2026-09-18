-- RayFlow 作业：WMS 批次变化生成
-- 作业类型：Flink SQL / Batch
-- 当前 MVP 固定处理 2026 年 8 月：dt >= 20260801 且 dt < 20260901。
-- 说明：本作业只生成 dwm_wms_lot_change，不做递归来源展开。
-- 调拨待评估。

SET 'execution.runtime-mode' = 'BATCH';

-- 定义测试和生产的 Paimon Catalog，读生产，写测试
${paimon-catalog}
${paimon-prod-catalog}

-- 测试环境一次性重建结果表，确保删除旧版非必要字段；生产环境不要执行此句。
DROP TABLE IF EXISTS `paimon`.`default`.dwm_wms_lot_change;

-- 结果表：一条 WMS 业务事件对应一条直接批次变化记录。
CREATE TABLE IF NOT EXISTS `paimon`.`default`.dwm_wms_lot_change (
  change_id STRING COMMENT '批次变化幂等键',
  operation_type STRING COMMENT '操作类型：PURCHASE_RECEIPT=采购入库建根；MOVE=库内转移且批次不变；RELOT=重新编批号；INTERNAL_CHANGE=内部批次变化；UNMAPPED=未配置的单据类型',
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
  source_warehouse STRING COMMENT '来源仓库编码；当前转移明细缺失时按同仓填充，跨仓调拨由调拨来源补齐',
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

-- 临时视图只在本次 RayFlow 作业运行期间存在，不是新增 Paimon 表。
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
  WHERE dt >= '20260801'
  AND dt < '20260901'
  AND COALESCE(order_type_code, '') NOT IN ('T2', '14')
  AND NULLIF(TRIM(to_batch), '') IS NOT NULL
  AND qty_received > 0;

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
    WHEN TRIM(from_lot) = TRIM(to_lot) THEN 'MOVE'
    WHEN UPPER(COALESCE(doc_type_code, '')) = 'RELOT'
      OR UPPER(COALESCE(doc_type_name, '')) LIKE '%RELOT%'
      THEN 'RELOT'
    WHEN doc_type_code IN ('XS', 'T3', 'STORER') THEN 'INTERNAL_CHANGE'
    ELSE 'UNMAPPED'
  END AS operation_type
FROM `paimon-prod`.`default`.dwd_wms_transfer_detail
  WHERE dt >= '20260801'
  AND dt < '20260901'
  AND status_code = '9'
  AND NULLIF(TRIM(from_lot), '') IS NOT NULL
  AND NULLIF(TRIM(to_lot), '') IS NOT NULL
  AND from_qty > 0
  AND to_qty > 0;

-- 采购入库：建立采购根批次。
INSERT INTO `paimon`.`default`.dwm_wms_lot_change (
  change_id, operation_type, source_type_code, source_type_name,
  is_lineage_edge, parent_lot_instance_id, child_lot_instance_id, source_lot_raw,
  target_lot_raw, primary_source_table,
  source_document_no, source_document_line_no, parent_material_code,
  child_material_code, parent_qty, child_qty, unit, owner_code,
  source_warehouse, target_warehouse, source_factory, target_factory, source_inventory_location, target_inventory_location,
  event_time
)
SELECT
  CAST(SHA2(CONCAT_WS('|', 'RECEIPT', source_document_no,
                 source_document_line_no, target_lot_raw), 256) AS STRING),
  'PURCHASE_RECEIPT', source_type_code, source_type_name, TRUE,
  CAST(NULL AS STRING),
  CONCAT_WS('|', owner_code, target_factory, warehouse_code,
            target_inventory_location, material_code, target_lot_raw),
  CAST(NULL AS STRING), target_lot_raw, 'dwd_wms_receipt_detail',
  source_document_no, source_document_line_no,
  material_code, material_code, CAST(NULL AS DECIMAL(20, 6)), child_qty, unit,
  owner_code, CAST(NULL AS STRING), warehouse_code, CAST(NULL AS STRING), target_factory,
  CAST(NULL AS STRING), target_inventory_location, event_time
FROM v_receipt_event;

-- 库内转移/RELOT/库存转换/货主变更：保存相邻批次关系。
INSERT INTO `paimon`.`default`.dwm_wms_lot_change (
  change_id, operation_type, source_type_code, source_type_name,
  is_lineage_edge, parent_lot_instance_id, child_lot_instance_id, source_lot_raw,
  target_lot_raw, primary_source_table,
  source_document_no, source_document_line_no, parent_material_code,
  child_material_code, parent_qty, child_qty, unit, owner_code,
  source_warehouse, target_warehouse, source_factory, target_factory, source_inventory_location, target_inventory_location,
  event_time
)
SELECT
  CAST(SHA2(CONCAT_WS('|', 'WMS_CHANGE', source_document_no,
  source_document_line_no,
                 source_lot_raw, target_lot_raw), 256) AS STRING),
  operation_type,
  source_type_code, source_type_name,
  operation_type IN ('RELOT', 'INTERNAL_CHANGE')
    AND source_lot_raw <> target_lot_raw,
  -- transfer_detail 当前只有一个 warehouse_code，同仓转移时父/子仓库均取该值；
  -- 跨仓调拨记录由调拨来源补齐 source_warehouse 与 target_warehouse。
  CONCAT_WS('|', owner_code, source_factory, target_warehouse,
            source_inventory_location, parent_material_code, source_lot_raw),
  CONCAT_WS('|', owner_code, target_factory, target_warehouse,
            target_inventory_location, child_material_code, target_lot_raw),
  source_lot_raw, target_lot_raw, 'dwd_wms_transfer_detail',
  source_document_no, source_document_line_no,
  parent_material_code, child_material_code, parent_qty, child_qty, unit,
  owner_code, target_warehouse, target_warehouse, source_factory, target_factory,
  source_inventory_location, target_inventory_location, event_time
FROM v_transfer_event;
