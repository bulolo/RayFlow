ALTER TABLE rf_job ADD COLUMN IF NOT EXISTS alert_recipients VARCHAR(2048) NOT NULL DEFAULT '';
COMMENT ON COLUMN rf_job.alert_recipients IS '作业告警 @ 接收人，逗号分隔的渠道用户 ID 或手机号';

ALTER TABLE rf_open_api_key ADD COLUMN IF NOT EXISTS encrypted_api_key TEXT;
COMMENT ON COLUMN rf_open_api_key.encrypted_api_key IS '加密保存的完整访问密钥，历史密钥为空';
