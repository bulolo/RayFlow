import { Space, Typography } from 'antd';
import StatusBadge from '../StatusBadge';
import type { FlinkCluster } from '../../types/api';

interface ClusterStatusProps {
  cluster: FlinkCluster;
}

export default function ClusterStatus({ cluster }: ClusterStatusProps) {
  return (
    <Space direction="vertical" size={2}>
      <Typography.Text strong>{cluster.clusterName}</Typography.Text>
      <Space size={8}>
        <StatusBadge status={cluster.status} />
        <Typography.Text type="secondary">{cluster.address}</Typography.Text>
      </Space>
    </Space>
  );
}
