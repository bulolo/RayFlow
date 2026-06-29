import { Table, Card, Tag, Space, Button, Input, Tree } from 'antd';
import { SearchOutlined, ReloadOutlined, DatabaseOutlined, TableOutlined } from '@ant-design/icons';
import type { TreeDataNode } from 'antd';

const catalogTree: TreeDataNode[] = [
  {
    title: 'default_catalog',
    key: 'default_catalog',
    icon: <DatabaseOutlined />,
    children: [
      {
        title: 'default_db',
        key: 'default_db',
        icon: <DatabaseOutlined />,
        children: [
          { title: 'user_behavior', key: 'user_behavior', icon: <TableOutlined />, isLeaf: true },
          { title: 'order_detail', key: 'order_detail', icon: <TableOutlined />, isLeaf: true },
          { title: 'product_catalog', key: 'product_catalog', icon: <TableOutlined />, isLeaf: true },
        ],
      },
      {
        title: 'analytics_db',
        key: 'analytics_db',
        icon: <DatabaseOutlined />,
        children: [
          { title: 'daily_metrics', key: 'daily_metrics', icon: <TableOutlined />, isLeaf: true },
          { title: 'realtime_dashboard', key: 'realtime_dashboard', icon: <TableOutlined />, isLeaf: true },
        ],
      },
    ],
  },
];

const mockSnapshots = [
  { key: '1', snapshotId: 42, commitTime: '2025-06-29 12:00:00', records: '1,250,000', size: '456 MB', status: 'COMMITTED' },
  { key: '2', snapshotId: 41, commitTime: '2025-06-29 11:00:00', records: '1,248,000', size: '454 MB', status: 'COMMITTED' },
  { key: '3', snapshotId: 40, commitTime: '2025-06-29 10:00:00', records: '1,245,000', size: '452 MB', status: 'COMMITTED' },
  { key: '4', snapshotId: 39, commitTime: '2025-06-29 09:00:00', records: '1,240,000', size: '450 MB', status: 'EXPIRED' },
];

const snapshotColumns = [
  { title: 'Snapshot ID', dataIndex: 'snapshotId', key: 'snapshotId' },
  { title: '提交时间', dataIndex: 'commitTime', key: 'commitTime' },
  { title: '记录数', dataIndex: 'records', key: 'records' },
  { title: '大小', dataIndex: 'size', key: 'size' },
  {
    title: '状态',
    dataIndex: 'status',
    key: 'status',
    render: (status: string) => <Tag color={status === 'COMMITTED' ? 'green' : 'default'}>{status}</Tag>,
  },
  {
    title: '操作',
    key: 'action',
    render: () => <Button type="link" size="small">回滚</Button>,
  },
];

export default function PaimonCatalog() {
  return (
    <div className="rf-page rf-animate-in">
      <div className="rf-page-header" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start' }}>
        <div>
          <h1 className="rf-page-title">Paimon Catalog</h1>
          <p className="rf-page-subtitle">管理 Apache Paimon 表与快照</p>
        </div>
        <Space>
          <Button icon={<ReloadOutlined />}>刷新</Button>
        </Space>
      </div>

      <div style={{ display: 'flex', gap: 16 }}>
        {/* Catalog Tree */}
        <Card className="rf-card" style={{ width: 280, flexShrink: 0 }}>
          <Input prefix={<SearchOutlined />} placeholder="搜索表" style={{ marginBottom: 16 }} />
          <Tree
            showIcon
            defaultExpandAll
            treeData={catalogTree}
            style={{ color: 'var(--rf-text-primary)' }}
          />
        </Card>

        {/* Table Detail + Snapshots */}
        <div style={{ flex: 1 }}>
          <Card className="rf-card" title="user_behavior" style={{ marginBottom: 16 }}
            styles={{ header: { borderBottom: '1px solid var(--rf-border)', color: 'var(--rf-text-primary)' } }}
          >
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4, 1fr)', gap: 16 }}>
              <div><span style={{ color: 'var(--rf-text-secondary)' }}>数据库</span><br /><strong>default_db</strong></div>
              <div><span style={{ color: 'var(--rf-text-secondary)' }}>分桶数</span><br /><strong>4</strong></div>
              <div><span style={{ color: 'var(--rf-text-secondary)' }}>主键</span><br /><strong>user_id, event_time</strong></div>
              <div><span style={{ color: 'var(--rf-text-secondary)' }}>存储格式</span><br /><strong>ORC</strong></div>
            </div>
          </Card>

          <Card className="rf-card" title="Snapshots"
            styles={{ header: { borderBottom: '1px solid var(--rf-border)', color: 'var(--rf-text-primary)' } }}
          >
            <Table columns={snapshotColumns} dataSource={mockSnapshots} pagination={false} size="small" />
          </Card>
        </div>
      </div>
    </div>
  );
}
