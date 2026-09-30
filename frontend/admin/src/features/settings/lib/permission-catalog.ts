export type PermissionAction = { key: string; label: string };
export type PermissionModule = { key: string; label: string; section: string; actions: PermissionAction[] };

const crud = [['read', '查看'], ['create', '创建'], ['update', '编辑'], ['delete', '删除']] as const;
const connection = [['read', '查看连接与资源'], ['create', '添加连接'], ['update', '编辑连接'], ['delete', '删除连接'], ['test', '测试连接']] as const;
function module(key: string, label: string, section: string, actions: readonly (readonly [string, string])[]): PermissionModule {
  return { key, label, section, actions: actions.map(([action, name]) => ({ key: `${key}:${action}`, label: name })) };
}

// Workspace UI capability catalogue, not backend authorization rules.
export const PERMISSION_CATALOG: PermissionModule[] = [
  module('overview', '总览', '总览', [['read', '查看总览']]),
  module('flink-job', 'Flink 作业（SQL / JAR）', '开发运维', [...crud, ['copy', '复制作业'], ['run', '运行与调试'], ['stop', '停止与取消'], ['publish', '发布版本与构建镜像'], ['savepoint', '保存点与恢复'], ['transfer', '导入、导出与差异对比']]),
  module('shell-job', 'Shell 作业', '开发运维', [...crud, ['copy', '复制作业'], ['run', '运行与调试'], ['stop', '停止与取消'], ['publish', '发布版本'], ['transfer', '导入、导出与差异对比']]),
  module('scheduler', '工作流', '任务调度', [...crud, ['copy', '复制工作流'], ['transfer', '导入与导出工作流'], ['publish', '发布工作流'], ['rollback', '回滚并发布历史版本'], ['schedule', '启停定时调度'], ['run', '手动执行与重试'], ['stop', '取消执行']]),
  module('flink-runtime', 'Flink 运行时', '资源中心', [['read', '查看运行时与日志'], ['create', '添加运行时'], ['update', '编辑运行时'], ['delete', '删除运行时'], ['test', '检查运行时'], ['transfer', '导入与导出运行时配置'], ['session', '启动与停止 Kubernetes Session'], ['gateway', '配置、启停与补齐 SQL Gateway']]),
  module('jar-resource', 'Flink JAR 资源', '资源中心', [['read', '查看 JAR 资源'], ['upload', '上传并登记 JAR'], ['update', '编辑 JAR 信息'], ['delete', '删除 JAR 资源']]),
  module('server', '服务器连接', '资源中心', connection),
  module('paimon', 'Paimon', '资源中心', [['read', '查看 Catalog、库表与快照'], ['create', '添加 Catalog'], ['update', '编辑 Catalog'], ['delete', '删除 Catalog'], ['test', '检查 Catalog'], ['query', '预览表数据'], ['delete-data', '删除表与空数据库']]),
  module('starrocks', 'StarRocks', '资源中心', [...connection, ['query', '数据查询'], ['execute', '执行变更 SQL'], ['deploy', '管理部署作业及部署、卸载'], ['transfer', '导入与导出部署作业']]),
  module('kafka', 'Kafka', '资源中心', [['read', '查看连接、Topic 与消费者'], ['create', '添加连接'], ['update', '编辑连接'], ['delete', '删除连接'], ['test', '测试连接'], ['topic', '创建与删除 Topic']]),
  module('fluss', 'Fluss', '资源中心', [...connection, ['topic', '创建、编辑与删除 Topic']]),
  module('debezium', 'Debezium CDC', '资源中心', [...connection, ['deploy', '创建、编辑与删除部署作业'], ['transfer', '导入与导出部署作业'], ['operate', '部署、卸载、暂停、恢复与重启连接器'], ['check', '检测源表 CDC 与同步部署状态']]),
  module('object-storage', '工作空间文件', '资源中心', [['read', '浏览、预览与下载文件']]),
  module('variable', '环境变量', '开发运维', [...crud, ['copy', '复制变量']]),
  module('member', '成员管理', '配置中心', [['read', '查看成员'], ['create', '添加成员'], ['update', '编辑账号与状态'], ['password', '重置密码'], ['delete', '移除成员']]),
  module('permission', '角色与权限', '配置中心', [['read', '查看角色和授权'], ['role', '管理角色'], ['grant', '绑定角色权限'], ['assign', '给成员分配角色']]),
  module('defaults', '默认设置', '配置中心', [['read', '查看'], ['update', '修改默认参数']]),
  module('image-registry', '镜像仓库', '配置中心', [['read', '查看'], ['update', '修改'], ['test', '测试连接']]),
  module('model-provider', '模型提供商', '配置中心', [['read', '查看'], ['update', '修改'], ['test', '测试连接']]),
  module('alert', '告警渠道', '配置中心', [...crud, ['test', '测试通知']]),
  module('plugin', '插件', '配置中心', [['read', '查看'], ['manage', '添加、配置与移除'], ['migrate', '执行 StreamPark 迁移']]),
  module('open-api', '开放 API', '配置中心', [['read', '查看'], ['manage', '启停接口与管理密钥']]),
];

export const PERMISSION_SECTIONS = ['总览', '开发运维', '任务调度', '资源中心', '配置中心'] as const;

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
