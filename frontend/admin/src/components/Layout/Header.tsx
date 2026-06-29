import { Layout, Avatar, Dropdown, Space, Badge, Input } from 'antd';
import {
  BellOutlined,
  UserOutlined,
  LogoutOutlined,
  SearchOutlined,
} from '@ant-design/icons';
import type { MenuProps } from 'antd';
import './Header.css';

const { Header: AntHeader } = Layout;

const userMenuItems: MenuProps['items'] = [
  {
    key: 'profile',
    icon: <UserOutlined />,
    label: '个人信息',
  },
  { type: 'divider' },
  {
    key: 'logout',
    icon: <LogoutOutlined />,
    label: '退出登录',
    danger: true,
  },
];

export default function Header() {
  return (
    <AntHeader className="rf-header">
      <div className="rf-header-left">
        <Input
          prefix={<SearchOutlined style={{ color: 'var(--rf-text-tertiary)' }} />}
          placeholder="搜索作业、集群、项目..."
          className="rf-search"
          variant="filled"
        />
      </div>

      <div className="rf-header-right">
        <Badge count={3} size="small">
          <BellOutlined className="rf-header-icon" />
        </Badge>

        <Dropdown menu={{ items: userMenuItems }} placement="bottomRight">
          <Space className="rf-header-user" size={8}>
            <Avatar size={28} icon={<UserOutlined />} style={{ background: 'var(--rf-primary)' }} />
            <span className="rf-header-username">Admin</span>
          </Space>
        </Dropdown>
      </div>
    </AntHeader>
  );
}
