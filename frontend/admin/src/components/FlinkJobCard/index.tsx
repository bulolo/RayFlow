import { Card, Space, Typography } from 'antd';
import StatusBadge from '../StatusBadge';
import type { FlinkJob } from '../../types/api';

interface FlinkJobCardProps {
  job: FlinkJob;
}

export default function FlinkJobCard({ job }: FlinkJobCardProps) {
  return (
    <Card size="small">
      <Space direction="vertical" size={4}>
        <Typography.Text strong>{job.jobName}</Typography.Text>
        <Space size={8}>
          <StatusBadge status={job.status} />
          <Typography.Text type="secondary">{job.jobType}</Typography.Text>
          <Typography.Text type="secondary">P{job.parallelism ?? 1}</Typography.Text>
        </Space>
      </Space>
    </Card>
  );
}
