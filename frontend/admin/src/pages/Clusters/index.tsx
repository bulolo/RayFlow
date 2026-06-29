import { Card, Table, Tag, Button, Space } from 'antd';
import { PlusOutlined, ReloadOutlined, CheckCircleOutlined, CloseCircleOutlined } from '@ant-design/icons';

const mockClusters = [
  { key: '1', id: 1, name: 'prod-k8s', type: 'kubernetes', address: 'http://flink-k8s.prod:8081', status: 'RUNNING', version: '2.0.0', taskManagers: 8, slots: 32 },
  { key: '2', id: 2, name: 'prod-yarn', type: 'yarn', address: 'http://yarn-rm.prod:8088', status: 'RUNNING', version: '2.0.0', taskManagers: 12, slots: 48 },
  { key: '3', id: 3, name: 'dev-standalone', type: 'standalone', address: 'http://localhost:8081', status: 'RUNNING', version: '2.0.0', taskManagers: 2, slots: 4 },
  { key: '4', id: 4, name: 'staging-k8s', type: 'kubernetes', address: 'http://flink-k8s.staging:8081', status: 'UNREACHABLE', version: '1.19.0', taskManagers: 0, slots: 0 },
];

const columns = [
  { title: '集群名称', dataIndex: 'name', key: 'name', render: (text: string) => <a style={{ fontWeight: 500 }}>{text}</a> },
  { title: '类型', dataIndex: 'type', key: 'type', render: (type: string) => <Tag>{type.toUpperCase()}</Tag> },
  { title: 'JobManager 地址', dataIndex: 'address', key: 'address', render: (text: string) => <code style={{ fontSize: 12 }}>{text}</code> },
  {
    title: '状态',
    dataIndex: 'status',
    key: 'status',
    render: (status: string) => (
      <Tag
        icon={status === 'RUNNING' ? <CheckCircleOutlined /> : <CloseCircleOutlined />}
        color={status === 'RUNNING' ? 'success' : 'error'}
      >
        {status}
      </Tag>
    ),
  },
  { title: 'Flink 版本', dataIndex: 'version', key: 'version' },
  { title: 'TaskManagers', dataIndex: 'taskManagers', key: 'taskManagers' },
  { title: 'Slots', dataIndex: 'slots', key: 'slots' },
  {
    title: '操作',
    key: 'action',
    render: () => (
      <Space>
        <Button type="link" size="small">检测</Button>
        <Button type="link" size="small">编辑</Button>
        <Button type="link" size="small" danger>删除</Button>
      </Space>
    ),
  },
];

export default function Clusters() {
  return (
    <div className="rf-page rf-animate-in">
      <div className="rf-page-header" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start' }}>
        <div>
          <h1 className="rf-page-title">Clusters</h1>
          <p className="rf-page-subtitle">管理 Flink 集群 (Standalone / YARN / Kubernetes)</p>
        </div>
        <Space>
          <Button icon={<ReloadOutlined />}>刷新</Button>
          <Button type="primary" icon={<PlusOutlined />}>添加集群</Button>
        </Space>
      </div>

      <Card className="rf-card">
        <Table columns={columns} dataSource={mockClusters} pagination={false} />
      </Card>
    </div>
  );
}
