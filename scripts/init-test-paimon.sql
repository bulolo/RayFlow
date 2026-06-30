UPDATE rf_paimon_catalog
SET
  warehouse = 's3://lakedata/paimon',
  metastore_type = 'filesystem',
  options = '{
    "type":"paimon",
    "s3.endpoint":"http://192.168.103.113:9010",
    "s3.access-key":"yTaSTipLTvJY86qkJGEO",
    "s3.secret-key":"SisnaqWR0uMxa52PjeZGq5HilQA1a3PRXDz4R8v4",
    "fs.s3a.connection.timeout":"600",
    "s3.path.style.access":"true",
    "fs.s3a.connection.maximum":"800"
  }',
  status = 'ACTIVE',
  description = '测试 Paimon Catalog',
  updated_at = CURRENT_TIMESTAMP,
  deleted = 0
WHERE catalog_name = 'paimon';

INSERT INTO rf_paimon_catalog (
  catalog_name,
  warehouse,
  metastore_type,
  options,
  status,
  description
)
SELECT
  'paimon',
  's3://lakedata/paimon',
  'filesystem',
  '{
    "type":"paimon",
    "s3.endpoint":"http://192.168.103.113:9010",
    "s3.access-key":"yTaSTipLTvJY86qkJGEO",
    "s3.secret-key":"SisnaqWR0uMxa52PjeZGq5HilQA1a3PRXDz4R8v4",
    "fs.s3a.connection.timeout":"600",
    "s3.path.style.access":"true",
    "fs.s3a.connection.maximum":"800"
  }',
  'ACTIVE',
  '测试 Paimon Catalog'
WHERE NOT EXISTS (
  SELECT 1
  FROM rf_paimon_catalog
  WHERE catalog_name = 'paimon'
);
