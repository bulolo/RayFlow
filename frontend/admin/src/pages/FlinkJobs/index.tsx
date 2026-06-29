import { useState } from 'react';
import { Table, Button, Tag, Space, Input, Select, Modal, Form, Radio } from 'antd';
import {
  PlusOutlined,
  SearchOutlined,
  PlayCircleOutlined,
  PauseCircleOutlined,
  SaveOutlined,
  DeleteOutlined,
  ReloadOutlined,
} from '@ant-design/icons';

const statusColor: Record<string, string> = {
  RUNNING: 'green',
  FINISHED: 'blue',
  FAILED: 'red',
  CANCELED: 'default',
  CREATED: 'orange',
  SUSPENDED: 'purple',
};

const mockJobs = [
  { key: '1', id: 1, name: 'user-behavior-etl', type: 'JAR', status: 'RUNNING', cluster: 'prod-k8s', parallelism: 8, startTime: '2025-06-29 08:30:00' },
  { key: '2', id: 2, name: 'order-realtime-sync', type: 'SQL', status: 'RUNNING', cluster: 'prod-yarn', parallelism: 4, startTime: '2025-06-29 06:00:00' },
  { key: '3', id: 3, name: 'log-aggregation', type: 'JAR', status: 'FAILED', cluster: 'dev-standalone', parallelism: 2, startTime: '2025-06-29 10:15:00' },
  { key: '4', id: 4, name: 'cdc-mysql-to-paimon', type: 'SQL', status: 'RUNNING', cluster: 'prod-k8s', parallelism: 6, startTime: '2025-06-28 22:00:00' },
  { key: '5', id: 5, name: 'feature-extraction', type: 'JAR', status: 'FINISHED', cluster: 'dev-standalone', parallelism: 4, startTime: '2025-06-29 09:00:00' },
  { key: '6', id: 6, name: 'clickstream-analysis', type: 'SQL', status: 'CREATED', cluster: 'prod-k8s', parallelism: 8, startTime: '-' },
];

export default function FlinkJobs() {
  const [isModalOpen, setIsModalOpen] = useState(false);

  const columns = [
    { title: 'ID', dataIndex: 'id', key: 'id', width: 60 },
    { title: '作业名称', dataIndex: 'name', key: 'name', render: (text: string) => <a style={{ fontWeight: 500 }}>{text}</a> },
    { title: '类型', dataIndex: 'type', key: 'type', render: (type: string) => <Tag>{type}</Tag>, width: 80 },
    {
      title: '状态',
      dataIndex: 'status',
      key: 'status',
      render: (status: string) => <Tag color={statusColor[status]}>{status}</Tag>,
      width: 110,
    },
    { title: '集群', dataIndex: 'cluster', key: 'cluster' },
    { title: '并行度', dataIndex: 'parallelism', key: 'parallelism', width: 80 },
    { title: '启动时间', dataIndex: 'startTime', key: 'startTime' },
    {
      title: '操作',
      key: 'action',
      width: 200,
      render: (_: unknown, record: { status: string }) => (
        <Space size={4}>
          {record.status === 'RUNNING' && (
            <>
              <Button type="text" size="small" icon={<PauseCircleOutlined />} title="停止" />
              <Button type="text" size="small" icon={<SaveOutlined />} title="Savepoint" />
            </>
          )}
          {(record.status === 'FAILED' || record.status === 'CANCELED' || record.status === 'FINISHED') && (
            <Button type="text" size="small" icon={<PlayCircleOutlined />} title="重启" />
          )}
          {record.status === 'CREATED' && (
            <Button type="text" size="small" icon={<PlayCircleOutlined style={{ color: '#52c41a' }} />} title="启动" />
          )}
          <Button type="text" size="small" danger icon={<DeleteOutlined />} title="删除" />
        </Space>
      ),
    },
  ];

  return (
    <div className="rf-page rf-animate-in">
      <div className="rf-page-header" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start' }}>
        <div>
          <h1 className="rf-page-title">Flink Jobs</h1>
          <p className="rf-page-subtitle">管理 Flink 流处理作业</p>
        </div>
        <Space>
          <Button icon={<ReloadOutlined />}>刷新</Button>
          <Button type="primary" icon={<PlusOutlined />} onClick={() => setIsModalOpen(true)}>
            创建作业
          </Button>
        </Space>
      </div>

      {/* Filters */}
      <div style={{ display: 'flex', gap: 12, marginBottom: 16 }}>
        <Input prefix={<SearchOutlined />} placeholder="搜索作业名称" style={{ width: 240 }} />
        <Select defaultValue="all" style={{ width: 120 }} options={[
          { value: 'all', label: '全部状态' },
          { value: 'RUNNING', label: 'Running' },
          { value: 'FAILED', label: 'Failed' },
          { value: 'FINISHED', label: 'Finished' },
          { value: 'CREATED', label: 'Created' },
        ]} />
        <Select defaultValue="all" style={{ width: 120 }} options={[
          { value: 'all', label: '全部类型' },
          { value: 'JAR', label: 'JAR' },
          { value: 'SQL', label: 'SQL' },
        ]} />
      </div>

      <Table columns={columns} dataSource={mockJobs} pagination={{ pageSize: 20, showTotal: (total) => `共 ${total} 条` }} />

      {/* Create Job Modal */}
      <Modal title="创建 Flink 作业" open={isModalOpen} onCancel={() => setIsModalOpen(false)} onOk={() => setIsModalOpen(false)} width={640}>
        <Form layout="vertical" style={{ marginTop: 16 }}>
          <Form.Item label="作业名称" name="name" rules={[{ required: true }]}>
            <Input placeholder="my-flink-job" />
          </Form.Item>
          <Form.Item label="作业类型" name="type" initialValue="JAR">
            <Radio.Group>
              <Radio.Button value="JAR">JAR</Radio.Button>
              <Radio.Button value="SQL">Flink SQL</Radio.Button>
            </Radio.Group>
          </Form.Item>
          <Form.Item label="目标集群" name="cluster" rules={[{ required: true }]}>
            <Select placeholder="选择集群" options={[
              { value: '1', label: 'prod-k8s' },
              { value: '2', label: 'prod-yarn' },
              { value: '3', label: 'dev-standalone' },
            ]} />
          </Form.Item>
          <Form.Item label="并行度" name="parallelism" initialValue={1}>
            <Input type="number" min={1} max={128} />
          </Form.Item>
          <Form.Item label="描述" name="description">
            <Input.TextArea rows={3} placeholder="作业描述（可选）" />
          </Form.Item>
        </Form>
      </Modal>
    </div>
  );
}
