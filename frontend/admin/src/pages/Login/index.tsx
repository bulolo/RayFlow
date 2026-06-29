import { Form, Input, Button, Card } from 'antd';
import { UserOutlined, LockOutlined } from '@ant-design/icons';
import './Login.css';

export default function Login() {
  return (
    <div className="rf-login">
      <div className="rf-login-bg" />
      <Card className="rf-login-card">
        <div className="rf-login-header">
          <div className="rf-login-logo">🐟</div>
          <h1 className="rf-login-title">RayFlow</h1>
          <p className="rf-login-subtitle">Flink / Fluss / Paimon 任务发布管理平台</p>
        </div>

        <Form size="large" layout="vertical">
          <Form.Item name="username" rules={[{ required: true, message: '请输入用户名' }]}>
            <Input prefix={<UserOutlined />} placeholder="用户名" />
          </Form.Item>
          <Form.Item name="password" rules={[{ required: true, message: '请输入密码' }]}>
            <Input.Password prefix={<LockOutlined />} placeholder="密码" />
          </Form.Item>
          <Form.Item>
            <Button type="primary" htmlType="submit" block style={{ height: 44 }}>
              登 录
            </Button>
          </Form.Item>
        </Form>

        <div className="rf-login-footer">
          默认账号: admin / admin123
        </div>
      </Card>
    </div>
  );
}
