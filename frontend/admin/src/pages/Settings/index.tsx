import { Card, Form, Input, Switch, Divider, Button, Space, Select } from 'antd';

export default function Settings() {
  return (
    <div className="rf-page rf-animate-in">
      <div className="rf-page-header">
        <h1 className="rf-page-title">Settings</h1>
        <p className="rf-page-subtitle">系统配置管理</p>
      </div>

      <div style={{ maxWidth: 720 }}>
        <Card className="rf-card" title="基础配置" style={{ marginBottom: 16 }}
          styles={{ header: { borderBottom: '1px solid var(--rf-border)', color: 'var(--rf-text-primary)' } }}
        >
          <Form layout="vertical">
            <Form.Item label="Flink Home 路径" name="flinkHome">
              <Input placeholder="/opt/flink" />
            </Form.Item>
            <Form.Item label="默认并行度" name="defaultParallelism">
              <Input type="number" defaultValue={1} />
            </Form.Item>
            <Form.Item label="Savepoint 存储路径" name="savepointDir">
              <Input placeholder="hdfs:///flink/savepoints" />
            </Form.Item>
            <Form.Item label="Checkpoint 存储路径" name="checkpointDir">
              <Input placeholder="hdfs:///flink/checkpoints" />
            </Form.Item>
          </Form>
        </Card>

        <Card className="rf-card" title="告警配置" style={{ marginBottom: 16 }}
          styles={{ header: { borderBottom: '1px solid var(--rf-border)', color: 'var(--rf-text-primary)' } }}
        >
          <Form layout="vertical">
            <Form.Item label="启用邮件告警">
              <Switch />
            </Form.Item>
            <Form.Item label="告警邮箱" name="alertEmail">
              <Input placeholder="admin@rayflow.dev" />
            </Form.Item>
            <Form.Item label="告警级别" name="alertLevel">
              <Select defaultValue="error" options={[
                { value: 'all', label: '全部' },
                { value: 'error', label: '仅错误' },
                { value: 'warning', label: '警告及以上' },
              ]} />
            </Form.Item>
          </Form>
        </Card>

        <Card className="rf-card" title="系统信息"
          styles={{ header: { borderBottom: '1px solid var(--rf-border)', color: 'var(--rf-text-primary)' } }}
        >
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 16 }}>
            <div><span style={{ color: 'var(--rf-text-secondary)' }}>版本</span><br /><strong>0.1.0-SNAPSHOT</strong></div>
            <div><span style={{ color: 'var(--rf-text-secondary)' }}>Flink 版本</span><br /><strong>2.0.0</strong></div>
            <div><span style={{ color: 'var(--rf-text-secondary)' }}>Java 版本</span><br /><strong>21.0.4</strong></div>
            <div><span style={{ color: 'var(--rf-text-secondary)' }}>Spring Boot</span><br /><strong>3.3.6</strong></div>
          </div>
          <Divider />
          <Space>
            <Button type="primary">保存配置</Button>
            <Button>重置</Button>
          </Space>
        </Card>
      </div>
    </div>
  );
}
