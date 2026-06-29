import { Table, Card, Tag, Space, Button, Input } from 'antd';
import { PlusOutlined, SearchOutlined, ReloadOutlined } from '@ant-design/icons';

const mockTopics = [
  { key: '1', name: 'user_events', partitions: 8, replicationFactor: 3, status: 'ACTIVE', records: '12.5M', size: '3.2 GB' },
  { key: '2', name: 'order_stream', partitions: 16, replicationFactor: 3, status: 'ACTIVE', records: '8.3M', size: '2.1 GB' },
  { key: '3', name: 'log_entries', partitions: 4, replicationFactor: 2, status: 'ACTIVE', records: '45.2M', size: '12.8 GB' },
  { key: '4', name: 'payment_events', partitions: 8, replicationFactor: 3, status: 'INACTIVE', records: '2.1M', size: '680 MB' },
];

const columns = [
  { title: 'Topic 名称', dataIndex: 'name', key: 'name', render: (text: string) => <a style={{ fontWeight: 500 }}>{text}</a> },
  { title: '分区数', dataIndex: 'partitions', key: 'partitions' },
  { title: '副本数', dataIndex: 'replicationFactor', key: 'replicationFactor' },
  {
    title: '状态',
    dataIndex: 'status',
    key: 'status',
    render: (status: string) => <Tag color={status === 'ACTIVE' ? 'green' : 'default'}>{status}</Tag>,
  },
  { title: '记录数', dataIndex: 'records', key: 'records' },
  { title: '存储大小', dataIndex: 'size', key: 'size' },
  {
    title: '操作',
    key: 'action',
    render: () => (
      <Space>
        <Button type="link" size="small">预览数据</Button>
        <Button type="link" size="small">配置</Button>
      </Space>
    ),
  },
];

export default function FlussManager() {
  return (
    <div className="rf-page rf-animate-in">
      <div className="rf-page-header" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start' }}>
        <div>
          <h1 className="rf-page-title">Fluss Manager</h1>
          <p className="rf-page-subtitle">管理 Fluss Topic 与数据流</p>
        </div>
        <Space>
          <Button icon={<ReloadOutlined />}>刷新</Button>
          <Button type="primary" icon={<PlusOutlined />}>创建 Topic</Button>
        </Space>
      </div>

      <Card className="rf-card" style={{ marginBottom: 16 }}>
        <div style={{ display: 'flex', gap: 12 }}>
          <Input prefix={<SearchOutlined />} placeholder="搜索 Topic" style={{ width: 240 }} />
        </div>
      </Card>

      <Table columns={columns} dataSource={mockTopics} pagination={false} />
    </div>
  );
}
