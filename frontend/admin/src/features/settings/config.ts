import type { SettingsTab } from '@/components/layout/settings-shell';
import {
  Bell,
  Bot,
  Container,
  Blocks,
  ShieldCheck,
  Unplug,
  SlidersHorizontal,
  Users,
} from 'lucide-react';

export type SettingsTabKey = 'alerts' | 'users' | 'permissions' | 'defaults' | 'model-providers' | 'image-registry' | 'open-api' | 'plugins';

export const settingsTabs: Array<SettingsTab<SettingsTabKey>> = [
  { key: 'plugins', label: '插件', description: '已添加插件与当前工作空间配置', group: '插件', icon: Blocks },
  { key: 'defaults', label: '默认设置', description: '系统级默认参数', group: '配置', icon: SlidersHorizontal },
  { key: 'image-registry', label: '镜像仓库', description: '作业镜像推送仓库', group: '配置', icon: Container },
  { key: 'model-providers', label: '模型提供商', description: 'OpenAI 兼容接口与默认模型', group: '配置', icon: Bot },
  { key: 'open-api', label: '开放 API', description: '第三方接口与访问密钥', group: '访问控制', icon: Unplug },
  { key: 'users', label: '成员管理', description: '成员账号、状态与登录信息', group: '访问控制', icon: Users },
  { key: 'permissions', label: '角色与权限', description: '角色与操作权限', group: '访问控制', icon: ShieldCheck },
  { key: 'alerts', label: '告警渠道', description: '通知方式与告警路由', group: '通知', icon: Bell },
];
