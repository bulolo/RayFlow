import { Tag } from 'antd';

const statusColors: Record<string, string> = {
  RUNNING: 'green',
  FINISHED: 'blue',
  FAILED: 'red',
  CANCELED: 'orange',
  CREATED: 'default',
  STOPPED: 'default',
  UNREACHABLE: 'red',
};

interface StatusBadgeProps {
  status?: string;
}

export default function StatusBadge({ status = 'UNKNOWN' }: StatusBadgeProps) {
  return <Tag color={statusColors[status] ?? 'default'}>{status}</Tag>;
}
