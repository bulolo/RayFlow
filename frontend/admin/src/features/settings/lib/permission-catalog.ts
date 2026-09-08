export type PermissionAction = { key: string; label: string };
export type PermissionModule = { key: string; label: string; section: string; actions: PermissionAction[] };

const crud = [['read', '查看'], ['create', '创建'], ['update', '编辑'], ['delete', '删除']] as const;
const connection = [...crud, ['test', '测试连接']] as const;
function module(key: string, label: string, section: string, actions: readonly (readonly [string, string])[]): PermissionModule {
  return { key, label, section, actions: actions.map(([action, name]) => ({ key: `${key}:${action}`, label: name })) };
}

// Workspace UI capability catalogue, not backend authorization rules.
export const PERMISSION_CATALOG: PermissionModule[] = [
  module('overview', '总览', '控制台', [['read', '查看总览']]),
  module('flink-job', 'Flink 作业（SQL / JAR）', '开发运维', [...crud, ['run', '运行与调试'], ['stop', '停止与取消'], ['publish', '发布版本与构建镜像'], ['savepoint', '保存点与恢复'], ['transfer', '导入、导出与差异对比']]),
  module('shell-job', 'Shell 作业', '开发运维', [...crud, ['run', '运行与调试'], ['stop', '停止与取消'], ['publish', '发布版本'], ['transfer', '导入、导出与差异对比']]),
  module('scheduler', '任务调度', '控制台', [...crud, ['publish', '发布工作流'], ['schedule', '启停定时调度'], ['run', '手动执行与重试'], ['stop', '取消执行']]),
  module('flink-runtime', 'Flink 运行时', '资源中心', connection),
  module('jar-resource', 'Flink JAR 资源', '资源中心', [...crud, ['upload', '上传 JAR']]),
  module('server', '服务器连接', '资源中心', connection),
  module('paimon', 'Paimon', '资源中心', [...connection, ['query', '数据查询'], ['execute', '执行维护与变更 SQL']]),
  module('starrocks', 'StarRocks', '资源中心', [...connection, ['query', '数据查询'], ['execute', '执行变更 SQL'], ['deploy', '部署作业管理']]),
  module('kafka', 'Kafka', '资源中心', [...connection, ['topic', 'Topic 管理'], ['consumer', '消费者管理']]),
  module('fluss', 'Fluss', '资源中心', connection),
  module('debezium', 'Debezium CDC', '资源中心', [...connection, ['operate', '部署、暂停与重启连接器']]),
  module('object-storage', '对象存储', '资源中心', [['read', '浏览与下载'], ['upload', '上传文件'], ['delete', '删除文件']]),
  module('variable', '环境变量', '配置中心', crud),
  module('member', '成员管理', '配置中心', [['read', '查看成员'], ['create', '添加成员'], ['update', '编辑账号与状态'], ['password', '重置密码'], ['delete', '移除成员']]),
  module('permission', '角色与权限', '配置中心', [['read', '查看角色和授权'], ['role', '管理角色'], ['grant', '绑定角色权限'], ['assign', '给用户分配角色']]),
  module('defaults', '默认设置', '配置中心', [['read', '查看'], ['update', '修改默认参数']]),
  module('image-registry', '镜像仓库', '配置中心', [['read', '查看'], ['update', '修改'], ['test', '测试连接']]),
  module('model-provider', '模型提供商', '配置中心', [['read', '查看'], ['update', '修改'], ['test', '测试连接']]),
  module('alert', '告警渠道', '配置中心', [...crud, ['test', '测试通知']]),
  module('plugin', '插件', '配置中心', [['read', '查看'], ['manage', '添加、配置与移除'], ['migrate', '执行 StreamPark 迁移']]),
  module('open-api', '开放 API', '配置中心', [['read', '查看'], ['manage', '启停接口与管理密钥']]),
];

export const PERMISSION_KEYS = new Set(PERMISSION_CATALOG.flatMap((group) => group.actions.map((action) => action.key)));

export function changePermission(grants: string[], key: string, checked: boolean): string[] {
  if (!PERMISSION_KEYS.has(key)) return grants;
  const prefix = key.split(':')[0];
  const next = new Set(grants);
  if (checked) {
    next.add(key);
    next.add(`${prefix}:read`);
  } else if (key.endsWith(':read')) {
    for (const item of next) if (item.startsWith(`${prefix}:`)) next.delete(item);
  } else next.delete(key);
  return [...next];
}
