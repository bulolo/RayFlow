import { Card, Table, Tag, Button, Space } from 'antd';
import { PlusOutlined, ReloadOutlined } from '@ant-design/icons';

const mockProjects = [
  { key: '1', id: 1, name: '实时数仓', type: 'flink', description: '基于 Flink + Paimon 的实时数仓项目', jobCount: 5, createdAt: '2025-06-01' },
  { key: '2', id: 2, name: '日志分析平台', type: 'flink', description: 'ELK 替代方案，基于 Flink 的日志处理', jobCount: 3, createdAt: '2025-06-10' },
  { key: '3', id: 3, name: '用户行为分析', type: 'fluss', description: '基于 Fluss 的用户行为实时分析', jobCount: 2, createdAt: '2025-06-15' },
  { key: '4', id: 4, name: '数据湖', type: 'paimon', description: 'Apache Paimon 数据湖项目', jobCount: 8, createdAt: '2025-05-20' },
];

const typeColor: Record<string, string> = {
  flink: 'blue',
  fluss: 'cyan',
  paimon: 'purple',
};

const columns = [
  { title: 'ID', dataIndex: 'id', key: 'id', width: 60 },
  { title: '项目名称', dataIndex: 'name', key: 'name', render: (text: string) => <a style={{ fontWeight: 500 }}>{text}</a> },
  { title: '类型', dataIndex: 'type', key: 'type', render: (type: string) => <Tag color={typeColor[type]}>{type.toUpperCase()}</Tag> },
  { title: '描述', dataIndex: 'description', key: 'description', ellipsis: true },
  { title: '作业数', dataIndex: 'jobCount', key: 'jobCount' },
  { title: '创建时间', dataIndex: 'createdAt', key: 'createdAt' },
  {
    title: '操作',
    key: 'action',
    render: () => (
      <Space>
        <Button type="link" size="small">编辑</Button>
        <Button type="link" size="small" danger>删除</Button>
      </Space>
    ),
  },
];

export default function Projects() {
  return (
    <div className="rf-page rf-animate-in">
      <div className="rf-page-header" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start' }}>
        <div>
          <h1 className="rf-page-title">Projects</h1>
          <p className="rf-page-subtitle">项目分组管理</p>
        </div>
        <Space>
          <Button icon={<ReloadOutlined />}>刷新</Button>
          <Button type="primary" icon={<PlusOutlined />}>创建项目</Button>
        </Space>
      </div>

      <Card className="rf-card">
        <Table columns={columns} dataSource={mockProjects} pagination={false} />
      </Card>
    </div>
  );
}
