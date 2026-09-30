'use client';

import { Badge, Modal } from '@/components/ui';
import type { DependencyAction, DependencyOverview, DependencyTaskRequest } from '@/shared/api/flink-dependencies';

export const dependencyActionLabels: Record<DependencyAction, string> = {
  PUBLISH: '发布到资源中心', PUBLISH_RUNTIME: '发布内置运行时清单',
  PREPARE: '准备依赖', CHECK: '检查依赖', REDOWNLOAD: '重新下载',
  CLEANUP: '清理未引用的旧下载文件', RESTART_RUNTIME: '重启内置 Flink',
};
export interface DependencyActionPreview {
  request: DependencyTaskRequest;
  names: string[];
  versions: Record<string, string>;
}

export function FlinkDependencyActionDialog({ pending, components, runtimeStatus, versionsValid, loading, onClose, onConfirm }: {
  pending: DependencyActionPreview | null;
  components: DependencyOverview['components'];
  runtimeStatus?: string;
  versionsValid: boolean;
  loading: boolean;
  onClose: () => void;
  onConfirm: (request: DependencyTaskRequest) => void;
}) {
  if (!pending) return null;
  const { request } = pending;
  const cleanup = request.action === 'CLEANUP';
  const resource = request.action === 'PUBLISH';
  const runtime = request.action === 'PUBLISH_RUNTIME';
  const selected = components.filter((row) => request.componentIds?.includes(row.component.id));
  const count = cleanup ? pending.names.length : selected.length;
  return <Modal open onOpenChange={(open) => { if (!open) onClose(); }} title={dependencyActionLabels[request.action]}
    description={cleanup ? '确认清理范围，已发布文件和作业资源会保留。' : '核对本次范围，组件版本统一在“维护版本与组件”中修改。'}
    titleExtra={<Badge>{request.profileId.replace('flink-', 'Flink ')}</Badge>}
    size={resource || runtime ? 'xl' : 'lg'} submitLabel="开始执行" submitDisabled={!versionsValid}
    submitLoading={loading} closeDisabled={loading} onSubmit={() => onConfirm(request)}
    submitClassName={cleanup ? 'bg-rose-600 hover:bg-rose-500' : undefined}>
    <div className="space-y-5">
      {!versionsValid ? <p role="alert" className="rounded-lg bg-rose-50 p-3 text-sm text-rose-700">组件版本配置已变化，请关闭弹窗刷新后重试。</p> : null}
      {resource ? <div className="grid gap-3 rounded-xl bg-slate-50 p-4 text-xs leading-5 sm:grid-cols-2">
        <div><h4 className="mb-1 font-semibold text-foreground">如何发布</h4><p className="text-muted-foreground">逐项校验；相同文件复用原 ID 和地址，新版本登记为新资源。失败项可单独重试。</p></div>
        <div><h4 className="mb-1 font-semibold text-foreground">对已有作业的影响</h4><p className="text-muted-foreground">不会替换旧作业引用，也不更新内置运行时清单或重启作业。</p></div>
      </div> : null}
      {runtime ? <section className="rounded-xl border border-border bg-slate-50 p-4 text-xs leading-5 text-muted-foreground" aria-label="内置运行时使用说明">
        <h3 className="mb-3 font-semibold text-foreground">内置运行时启动清单：{runtimeStatus === 'PUBLISHED' ? '已发布' : runtimeStatus === 'UNAVAILABLE' ? '状态不可用' : '未发布'}</h3>
        <div className="grid gap-4 sm:grid-cols-2">
          <div><h4 className="mb-1 font-semibold text-foreground">发布范围</h4><p>首次须勾选全部组件；以后按勾选项更新，其他已发布组件保留。本次全部成功才更新清单，不登记资源中心 JAR；暂不支持从清单移除组件。</p></div>
          <div><h4 className="mb-1 font-semibold text-foreground">生效方式</h4><p>启用 S3 加载的内置 Flink 在启动时读取清单；等待首次发布的实例会继续启动，现有实例不会自动重启。1.3.6 旧容器切换加载方式需另行维护。</p></div>
        </div>
        <p className="mt-3 border-t border-border pt-3">已发布不代表运行中实例已加载，不会改写已有作业引用。</p>
      </section> : null}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="text-sm font-semibold text-foreground">{cleanup ? `本次清理 ${count} 个旧文件` : `本次仅处理 ${count} 个已选组件`}</h3>
        {resource ? <span className="text-xs text-muted-foreground">{selected.filter((row) => row.resourceId).length} 项已有资源记录</span> : null}
      </div>
      {cleanup ? <>
        <div className="rounded-lg border border-amber-200 bg-amber-50 p-4 text-sm leading-6 text-amber-900">只删除准备区中未引用的旧下载文件，执行前会再次检查引用。资源中心 JAR、服务器原本地 JAR 和已发布副本都会保留。</div>
        <ul className="divide-y divide-border-subtle rounded-lg border border-border">{pending.names.map((name) => <li key={name} className="break-all px-4 py-3 font-mono text-xs">{name}</li>)}</ul>
      </> : <div className="overflow-x-auto rounded-xl border border-border">
        <table className="w-full text-left text-sm">
          <thead className="bg-slate-50 text-xs text-muted-foreground"><tr><th className="px-4 py-3 font-medium">组件</th><th className="whitespace-nowrap px-4 py-3 font-medium">配置版本</th>{resource ? <th className="px-4 py-3 font-medium">资源中心</th> : null}</tr></thead>
          <tbody className="divide-y divide-border-subtle">{selected.map((row) => <tr key={row.component.id}>
            <td className="max-w-sm px-4 py-3"><p className="font-medium text-foreground">{row.component.name}</p><p className="mt-1 break-all font-mono text-xs text-muted-foreground">{row.component.groupId}:{row.component.id}</p></td>
            <td className="whitespace-nowrap px-4 py-3 align-top font-mono text-xs" aria-label={`${row.component.name} 版本`}>{pending.versions[row.component.id]}</td>
            {resource ? <td className="max-w-xs px-4 py-3 text-xs leading-5 text-muted-foreground">{pending.versions[row.component.id] !== row.component.version ? '版本配置已变化，请关闭弹窗刷新后重试' : row.resourceId ? `已在资源中心 #${row.resourceId}：校验后复用原 ID 和地址` : '当前文件未登记：执行时核对已有资源，避免重复登记'}</td> : null}
          </tr>)}</tbody>
        </table>
      </div>}
      {!cleanup && !resource && !runtime ? <p className="rounded-lg bg-slate-50 p-4 text-xs leading-5 text-muted-foreground">按当前配置的版本处理；已有有效文件会复用，重新下载会重新获取所选包。本次操作不更新作业引用或发布清单。</p> : null}
    </div>
  </Modal>;
}
