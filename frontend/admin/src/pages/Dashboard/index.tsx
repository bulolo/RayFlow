import { Row, Col, Card, Statistic, Table, Tag, Progress } from 'antd';
import {
  ThunderboltOutlined,
  CheckCircleOutlined,
  CloseCircleOutlined,
  ClusterOutlined,
  ArrowUpOutlined,
} from '@ant-design/icons';
import { AreaChart, Area, XAxis, YAxis, CartesianGrid, Tooltip, ResponsiveContainer } from 'recharts';
import './Dashboard.css';

// 模拟数据
const chartData = [
  { time: '00:00', throughput: 4000, latency: 24 },
  { time: '04:00', throughput: 3000, latency: 22 },
  { time: '08:00', throughput: 6000, latency: 28 },
  { time: '12:00', throughput: 8000, latency: 32 },
  { time: '16:00', throughput: 7500, latency: 30 },
  { time: '20:00', throughput: 9000, latency: 26 },
  { time: '23:59', throughput: 5500, latency: 20 },
];

const recentJobs = [
  { key: '1', name: 'user-behavior-etl', status: 'RUNNING', cluster: 'prod-k8s', startTime: '2025-06-29 08:30:00', parallelism: 8 },
  { key: '2', name: 'order-realtime-sync', status: 'RUNNING', cluster: 'prod-yarn', startTime: '2025-06-29 06:00:00', parallelism: 4 },
  { key: '3', name: 'log-aggregation', status: 'FAILED', cluster: 'dev-standalone', startTime: '2025-06-29 10:15:00', parallelism: 2 },
  { key: '4', name: 'cdc-mysql-to-paimon', status: 'RUNNING', cluster: 'prod-k8s', startTime: '2025-06-28 22:00:00', parallelism: 6 },
  { key: '5', name: 'feature-extraction', status: 'FINISHED', cluster: 'dev-standalone', startTime: '2025-06-29 09:00:00', parallelism: 4 },
];

const statusColor: Record<string, string> = {
  RUNNING: 'green',
  FINISHED: 'blue',
  FAILED: 'red',
  CANCELED: 'default',
  CREATED: 'orange',
};

const columns = [
  { title: '作业名称', dataIndex: 'name', key: 'name', render: (text: string) => <a>{text}</a> },
  {
    title: '状态',
    dataIndex: 'status',
    key: 'status',
    render: (status: string) => <Tag color={statusColor[status]}>{status}</Tag>,
  },
  { title: '集群', dataIndex: 'cluster', key: 'cluster' },
  { title: '并行度', dataIndex: 'parallelism', key: 'parallelism' },
  { title: '启动时间', dataIndex: 'startTime', key: 'startTime' },
];

export default function Dashboard() {
  return (
    <div className="rf-page rf-animate-in">
      <div className="rf-page-header">
        <h1 className="rf-page-title">Dashboard</h1>
        <p className="rf-page-subtitle">全局概览 · 实时监控</p>
      </div>

      {/* Statistics Cards */}
      <Row gutter={[16, 16]} style={{ marginBottom: 24 }}>
        <Col xs={24} sm={12} lg={6}>
          <div className="rf-stat-card">
            <div className="rf-stat-icon rf-stat-icon--primary">
              <ThunderboltOutlined />
            </div>
            <Statistic
              title={<span className="rf-stat-label">运行中作业</span>}
              value={12}
              valueStyle={{ color: '#f1f5f9', fontSize: 30, fontWeight: 700 }}
              suffix={<ArrowUpOutlined style={{ fontSize: 14, color: '#52c41a' }} />}
            />
          </div>
        </Col>
        <Col xs={24} sm={12} lg={6}>
          <div className="rf-stat-card">
            <div className="rf-stat-icon rf-stat-icon--success">
              <CheckCircleOutlined />
            </div>
            <Statistic
              title={<span className="rf-stat-label">已完成作业</span>}
              value={158}
              valueStyle={{ color: '#f1f5f9', fontSize: 30, fontWeight: 700 }}
            />
          </div>
        </Col>
        <Col xs={24} sm={12} lg={6}>
          <div className="rf-stat-card">
            <div className="rf-stat-icon rf-stat-icon--error">
              <CloseCircleOutlined />
            </div>
            <Statistic
              title={<span className="rf-stat-label">失败作业</span>}
              value={3}
              valueStyle={{ color: '#ff4d4f', fontSize: 30, fontWeight: 700 }}
            />
          </div>
        </Col>
        <Col xs={24} sm={12} lg={6}>
          <div className="rf-stat-card">
            <div className="rf-stat-icon rf-stat-icon--info">
              <ClusterOutlined />
            </div>
            <Statistic
              title={<span className="rf-stat-label">活跃集群</span>}
              value={4}
              valueStyle={{ color: '#f1f5f9', fontSize: 30, fontWeight: 700 }}
            />
          </div>
        </Col>
      </Row>

      {/* Charts + Cluster Health */}
      <Row gutter={[16, 16]} style={{ marginBottom: 24 }}>
        <Col xs={24} lg={16}>
          <Card
            title="数据吞吐量 (条/秒)"
            className="rf-card"
            styles={{ header: { borderBottom: '1px solid var(--rf-border)', color: 'var(--rf-text-primary)' } }}
          >
            <ResponsiveContainer width="100%" height={280}>
              <AreaChart data={chartData}>
                <defs>
                  <linearGradient id="colorThroughput" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="5%" stopColor="#1677ff" stopOpacity={0.3} />
                    <stop offset="95%" stopColor="#1677ff" stopOpacity={0} />
                  </linearGradient>
                </defs>
                <CartesianGrid strokeDasharray="3 3" stroke="rgba(255,255,255,0.06)" />
                <XAxis dataKey="time" stroke="#64748b" fontSize={12} />
                <YAxis stroke="#64748b" fontSize={12} />
                <Tooltip
                  contentStyle={{
                    background: '#1e293b',
                    border: '1px solid rgba(255,255,255,0.1)',
                    borderRadius: 8,
                    color: '#f1f5f9',
                  }}
                />
                <Area
                  type="monotone"
                  dataKey="throughput"
                  stroke="#1677ff"
                  strokeWidth={2}
                  fillOpacity={1}
                  fill="url(#colorThroughput)"
                />
              </AreaChart>
            </ResponsiveContainer>
          </Card>
        </Col>

        <Col xs={24} lg={8}>
          <Card
            title="集群资源使用"
            className="rf-card"
            styles={{ header: { borderBottom: '1px solid var(--rf-border)', color: 'var(--rf-text-primary)' } }}
          >
            <div style={{ display: 'flex', flexDirection: 'column', gap: 20 }}>
              <div>
                <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: 8 }}>
                  <span style={{ color: 'var(--rf-text-secondary)' }}>CPU 使用率</span>
                  <span style={{ fontWeight: 600 }}>67%</span>
                </div>
                <Progress percent={67} showInfo={false} strokeColor="#1677ff" trailColor="rgba(255,255,255,0.06)" />
              </div>
              <div>
                <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: 8 }}>
                  <span style={{ color: 'var(--rf-text-secondary)' }}>内存使用率</span>
                  <span style={{ fontWeight: 600 }}>82%</span>
                </div>
                <Progress percent={82} showInfo={false} strokeColor="#faad14" trailColor="rgba(255,255,255,0.06)" />
              </div>
              <div>
                <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: 8 }}>
                  <span style={{ color: 'var(--rf-text-secondary)' }}>TaskManager Slots</span>
                  <span style={{ fontWeight: 600 }}>24/32</span>
                </div>
                <Progress percent={75} showInfo={false} strokeColor="#52c41a" trailColor="rgba(255,255,255,0.06)" />
              </div>
              <div>
                <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: 8 }}>
                  <span style={{ color: 'var(--rf-text-secondary)' }}>磁盘使用率</span>
                  <span style={{ fontWeight: 600 }}>45%</span>
                </div>
                <Progress percent={45} showInfo={false} strokeColor="#722ed1" trailColor="rgba(255,255,255,0.06)" />
              </div>
            </div>
          </Card>
        </Col>
      </Row>

      {/* Recent Jobs Table */}
      <Card
        title="最近作业"
        className="rf-card"
        styles={{ header: { borderBottom: '1px solid var(--rf-border)', color: 'var(--rf-text-primary)' } }}
      >
        <Table
          columns={columns}
          dataSource={recentJobs}
          pagination={false}
          size="middle"
        />
      </Card>
    </div>
  );
}
