import { useState } from 'react';
import { Outlet, useNavigate, useLocation } from 'react-router-dom';
import { Layout, Menu } from 'antd';
import {
  DashboardOutlined,
  ThunderboltOutlined,
  CloudServerOutlined,
  DatabaseOutlined,
  ClusterOutlined,
  ProjectOutlined,
  SettingOutlined,
  MenuFoldOutlined,
  MenuUnfoldOutlined,
} from '@ant-design/icons';
import Header from './Header';
import './AppLayout.css';

const { Sider, Content } = Layout;

const menuItems = [
  {
    key: '/dashboard',
    icon: <DashboardOutlined />,
    label: 'Dashboard',
  },
  {
    key: '/flink/jobs',
    icon: <ThunderboltOutlined />,
    label: 'Flink Jobs',
  },
  {
    key: '/fluss',
    icon: <CloudServerOutlined />,
    label: 'Fluss Manager',
  },
  {
    key: '/paimon',
    icon: <DatabaseOutlined />,
    label: 'Paimon Catalog',
  },
  {
    key: '/clusters',
    icon: <ClusterOutlined />,
    label: 'Clusters',
  },
  {
    key: '/projects',
    icon: <ProjectOutlined />,
    label: 'Projects',
  },
  {
    key: '/settings',
    icon: <SettingOutlined />,
    label: 'Settings',
  },
];

export default function AppLayout() {
  const [collapsed, setCollapsed] = useState(false);
  const navigate = useNavigate();
  const location = useLocation();

  return (
    <Layout className="rf-layout">
      <Sider
        trigger={null}
        collapsible
        collapsed={collapsed}
        width={240}
        collapsedWidth={64}
        className="rf-sider"
      >
        <div className="rf-logo">
          <div className="rf-logo-icon">🐟</div>
          {!collapsed && <span className="rf-logo-text">RayFlow</span>}
        </div>

        <Menu
          mode="inline"
          selectedKeys={[location.pathname]}
          items={menuItems}
          onClick={({ key }) => navigate(key)}
          className="rf-menu"
        />

        <div className="rf-sider-toggle" onClick={() => setCollapsed(!collapsed)}>
          {collapsed ? <MenuUnfoldOutlined /> : <MenuFoldOutlined />}
        </div>
      </Sider>

      <Layout>
        <Header />
        <Content className="rf-content">
          <Outlet />
        </Content>
      </Layout>
    </Layout>
  );
}
