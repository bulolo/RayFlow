'use client';

import { Clock, HelpCircle, History, Save, ShieldAlert, Sliders, Trash2 } from 'lucide-react';
import { Badge, Button, Select } from '@/components/ui';
import type { NotificationChannelResp } from '@/lib/notification-channels';
import type { VersionSnapshot, Workflow } from '@/features/scheduler/types';

export function HistoryVersionsModal({
  open,
  workflow,
  versions,
  onRollback,
  onClose,
}: {
  open: boolean;
  workflow: Workflow | null;
  versions: VersionSnapshot[];
  onRollback: (snapshot: VersionSnapshot) => void;
  onClose: () => void;
}) {
  if (!open || !workflow) return null;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 backdrop-blur-sm animate-in fade-in duration-200">
      <div className="w-full max-w-lg rounded-xl border border-slate-200 bg-white p-6 shadow-2xl animate-in zoom-in-95 duration-200">
        <div className="mb-4 flex items-center justify-between border-b border-slate-100 pb-3">
          <div className="flex items-center gap-2">
            <History className="h-4.5 w-4.5 text-primary" />
            <h3 className="text-sm font-bold text-slate-800">工作流历史版本快照</h3>
          </div>
          <Badge tone="neutral" className="text-xs font-bold">{workflow.name}</Badge>
        </div>

        <div className="max-h-[320px] space-y-3 overflow-y-auto pr-1">
          {versions.length === 0 ? (
            <div className="py-8 text-center text-xs italic text-slate-400">暂无历史保存的版本快照记录</div>
          ) : (
            versions.map((snapshot, index) => (
              <div key={index} className="flex items-center justify-between gap-4 rounded-lg border border-slate-200 p-3 bg-slate-50/50 transition-all hover:bg-white">
                <div>
                  <div className="flex items-center gap-2">
                    <Badge tone="info" className="text-xs font-bold">{snapshot.version}</Badge>
                    <span className="text-xs font-semibold text-slate-400">{snapshot.time}</span>
                  </div>
                  <p className="mt-1 text-xs font-medium text-slate-600">{snapshot.remark}</p>
                  <span className="mt-1 block text-[10px] text-slate-400">包含节点数: {snapshot.nodes.length} 个 | 连线数: {snapshot.edges.length} 条</span>
                </div>
                <Button
                  onClick={() => onRollback(snapshot)}
                  className="h-7 shrink-0 rounded-md border border-slate-200 bg-white px-3 text-xs font-bold text-slate-600 transition-all active:scale-95 hover:bg-slate-50"
                >
                  回滚此版本
                </Button>
              </div>
            ))
          )}
        </div>

        <div className="mt-6 flex justify-end border-t border-slate-100 pt-4">
          <Button onClick={onClose} className="h-8 rounded-lg border border-slate-200 bg-white px-4 text-xs font-bold text-slate-600 transition-all active:scale-95 hover:bg-slate-50">
            关闭窗口
          </Button>
        </div>
      </div>
    </div>
  );
}

export function SaveVersionModal({
  open,
  versionRemark,
  onRemarkChange,
  onClose,
  onConfirm,
}: {
  open: boolean;
  versionRemark: string;
  onRemarkChange: (value: string) => void;
  onClose: () => void;
  onConfirm: () => void;
}) {
  if (!open) return null;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 backdrop-blur-sm animate-in fade-in duration-200">
      <div className="w-full max-w-sm rounded-xl border border-slate-200 bg-white p-6 shadow-2xl animate-in zoom-in-95 duration-200">
        <h3 className="flex items-center gap-1.5 text-sm font-bold text-slate-800">
          <Save className="h-4 w-4 text-primary" />
          保存新版本快照
        </h3>
        <p className="mt-2 text-xs leading-relaxed text-slate-400">
          本次保存将生成新的快照节点记录，请输入备注以记录本次工作流拓扑的修改背景。
        </p>
        <div className="mt-4">
          <span className="mb-1.5 block text-xs font-semibold text-slate-500">版本修改备注</span>
          <textarea
            value={versionRemark}
            onChange={(event) => onRemarkChange(event.target.value)}
            placeholder="例如：添加了支付流水明细层作业，配置了容错重试"
            rows={2}
            className="w-full resize-none rounded-lg border border-slate-200 bg-white p-3 text-xs leading-normal text-slate-700 outline-none transition duration-200 focus:border-primary"
          />
        </div>
        <div className="mt-5 flex justify-end gap-2.5 border-t border-slate-100 pt-4">
          <Button onClick={onClose} className="h-8 rounded-lg border border-slate-200 bg-white px-3 text-xs font-bold text-slate-600 transition-all active:scale-95 hover:bg-slate-50">
            取消
          </Button>
          <Button onClick={onConfirm} className="h-8 rounded-lg border-transparent bg-primary px-4 text-xs font-bold text-white shadow-sm transition-all active:scale-95 hover:bg-primary/95">
            保存并创建版本
          </Button>
        </div>
      </div>
    </div>
  );
}

export function ScheduleConfigModal({
  open,
  workflow,
  channelsList,
  onWorkflowChange,
  onClose,
  onSave,
}: {
  open: boolean;
  workflow: Workflow | null;
  channelsList: NotificationChannelResp[];
  onWorkflowChange: (workflow: Workflow) => void;
  onClose: () => void;
  onSave: () => void;
}) {
  if (!open || !workflow) return null;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 backdrop-blur-sm animate-in fade-in duration-200">
      <div className="max-h-[90vh] w-full max-w-lg overflow-y-auto rounded-xl border border-slate-200 bg-white p-6 shadow-2xl animate-in zoom-in-95 duration-200">
        <div className="mb-4 flex items-center justify-between border-b border-slate-100 pb-3">
          <div className="flex items-center gap-2">
            <Clock className="h-4.5 w-4.5 text-primary" />
            <h3 className="text-sm font-bold text-slate-800">调度配置与变量设置</h3>
          </div>
          <Badge tone="neutral" className="text-xs font-bold">Workflow ID: {workflow.id}</Badge>
        </div>

        <div className="space-y-4">
          <div className="grid grid-cols-2 gap-4">
            <div>
              <span className="mb-1.5 block text-xs font-semibold text-slate-500">工作流名称</span>
              <input
                type="text"
                value={workflow.name}
                onChange={(event) => onWorkflowChange({ ...workflow, name: event.target.value })}
                className="h-9 w-full rounded-lg border border-slate-200 bg-white px-3 text-xs font-bold text-slate-800 outline-none transition duration-200 focus:border-primary"
              />
            </div>
            <div>
              <span className="mb-1.5 block text-xs font-semibold text-slate-500">调度周期描述</span>
              <input
                type="text"
                value={workflow.period}
                onChange={(event) => onWorkflowChange({ ...workflow, period: event.target.value })}
                className="h-9 w-full rounded-lg border border-slate-200 bg-white px-3 text-xs font-medium text-slate-700 outline-none transition duration-200 focus:border-primary"
                placeholder="e.g. 每天 01:00"
              />
            </div>
          </div>

          <div className="grid grid-cols-2 items-center gap-4">
            <div>
              <span className="mb-1.5 block text-xs font-semibold text-slate-500">Cron 定时表达式</span>
              <input
                type="text"
                value={workflow.cron}
                onChange={(event) => onWorkflowChange({ ...workflow, cron: event.target.value })}
                className="h-9 w-full rounded-lg border border-slate-200 bg-white px-3 font-mono text-xs font-bold text-slate-700 outline-none transition duration-200 focus:border-primary"
              />
            </div>
            <div>
              <span className="mb-1.5 block text-xs font-semibold text-slate-500">定时调度状态</span>
              <Select
                value={workflow.status}
                onValueChange={(value) => onWorkflowChange({ ...workflow, status: value as Workflow['status'] })}
                options={[
                  { label: '启用定时调度 (ACTIVE)', value: 'ACTIVE' },
                  { label: '挂起/暂停调度 (PAUSED)', value: 'PAUSED' },
                ]}
              />
            </div>
          </div>

          <div className="mt-2 border-t border-slate-100 pt-4">
            <span className="mb-3 flex items-center gap-1.5 text-xs font-bold text-slate-700">
              <ShieldAlert className="h-4 w-4 text-primary" />
              工作流控制与容错策略
            </span>

            <div className="grid grid-cols-2 gap-4">
              <div>
                <span className="mb-1.5 flex cursor-help items-center gap-1 text-xs font-semibold text-slate-500" title="当调度时间重叠或重复触发时，如何处理两个相同的实例">
                  并发运行策略
                  <HelpCircle className="h-3.5 w-3.5 text-slate-400" />
                </span>
                <Select
                  value={workflow.concurrentPolicy}
                  onValueChange={(value) => onWorkflowChange({ ...workflow, concurrentPolicy: value as Workflow['concurrentPolicy'] })}
                  options={[
                    { label: '禁止并发 (排队等待上一个结束)', value: 'SERIAL_RUNS' },
                    { label: '允许并发 (多个实例同时运行)', value: 'CONCURRENT' },
                  ]}
                />
              </div>

              <div>
                <span className="mb-1.5 flex items-center gap-1 text-xs font-semibold text-slate-500">执行拓扑模式</span>
                <Select
                  value={workflow.executionMode}
                  onValueChange={(value) => onWorkflowChange({ ...workflow, executionMode: value as Workflow['executionMode'] })}
                  options={[
                    { label: '拓扑模式 (满足依赖的节点并行起)', value: 'TOPOLOGY' },
                    { label: '强串行模式 (按节点ID绝对依次执行)', value: 'SERIAL_QUEUE' },
                  ]}
                />
              </div>
            </div>

            <div className="mt-3">
              <span className="mb-1.5 flex cursor-help items-center gap-1 text-xs font-semibold text-slate-500" title="若前置有任务运行失败，后续任务如何流转">
                全局上游失败策略
                <HelpCircle className="h-3.5 w-3.5 text-slate-400" />
              </span>
              <Select
                value={workflow.failureStrategy}
                onValueChange={(value) => onWorkflowChange({ ...workflow, failureStrategy: value as Workflow['failureStrategy'] })}
                options={[
                  { label: '强行阻断 (BLOCK_ALL - 默认安全策略)', value: 'BLOCK_ALL' },
                  { label: '忽略失败继续 (CONTINUE_NEXT - 顺延起下一个)', value: 'CONTINUE_NEXT' },
                ]}
              />
            </div>

            <div className="mt-3">
              <span className="mb-1.5 flex items-center gap-1 text-xs font-semibold text-slate-500">关联系统告警渠道</span>
              <Select
                value={String(workflow.alertChannelId ?? '')}
                onValueChange={(value) => onWorkflowChange({ ...workflow, alertChannelId: value ? Number(value) : undefined })}
                options={[
                  { label: '-- 不绑定告警渠道 --', value: '' },
                  ...channelsList.map((channel) => ({
                    label: `${channel.name} (${channel.type === 'wecom' ? '企业微信' : channel.type === 'dingtalk' ? '钉钉' : channel.type === 'feishu' ? '飞书' : channel.type === 'inapp' ? '站内信' : 'Webhook'})`,
                    value: String(channel.id ?? ''),
                  })),
                ]}
              />
            </div>
          </div>

          <div className="mt-2 border-t border-slate-100 pt-4">
            <div className="mb-3 flex items-center justify-between">
              <span className="flex items-center gap-1.5 text-xs font-bold text-slate-700">
                <Sliders className="h-4 w-4 text-primary" />
                工作流全局上下文参数
              </span>
              <Button
                onClick={() => onWorkflowChange({ ...workflow, variables: [...workflow.variables, { key: `param_${Date.now().toString().slice(-4)}`, value: '' }] })}
                className="h-6 border border-slate-200 px-2 text-[10px] font-bold text-primary transition-all active:scale-95 hover:bg-slate-50"
              >
                + 添加参数
              </Button>
            </div>

            {workflow.variables.length === 0 ? (
              <div className="py-2 text-center text-xs italic text-slate-400">未定义全局参数，可在下方或 SQL 内部通过 {'${变量名}'} 引用参数。</div>
            ) : (
              <div className="max-h-[120px] space-y-2 overflow-y-auto pr-1">
                {workflow.variables.map((variable, index) => (
                  <div key={index} className="flex items-center gap-2">
                    <input
                      type="text"
                      value={variable.key}
                      onChange={(event) => {
                        const variables = [...workflow.variables];
                        variables[index].key = event.target.value;
                        onWorkflowChange({ ...workflow, variables });
                      }}
                      placeholder="键名 (e.g. dt)"
                      className="h-8 flex-1 rounded-lg border border-slate-200 bg-white px-2 text-xs font-bold text-slate-700 outline-none focus:border-primary"
                    />
                    <span className="text-xs text-slate-400">=</span>
                    <input
                      type="text"
                      value={variable.value}
                      onChange={(event) => {
                        const variables = [...workflow.variables];
                        variables[index].value = event.target.value;
                        onWorkflowChange({ ...workflow, variables });
                      }}
                      placeholder="键值 (e.g. ${yyyy-MM-dd})"
                      className="h-8 flex-1 rounded-lg border border-slate-200 bg-white px-2 text-xs text-slate-700 outline-none focus:border-primary"
                    />
                    <button
                      onClick={() => onWorkflowChange({ ...workflow, variables: workflow.variables.filter((_, currentIndex) => currentIndex !== index) })}
                      className="flex h-8 w-8 shrink-0 items-center justify-center text-slate-400 hover:text-rose-500"
                      title="删除参数"
                    >
                      <Trash2 className="h-4 w-4" />
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>

          <div>
            <span className="mb-1.5 block text-xs font-semibold text-slate-500">工作流描述</span>
            <textarea
              value={workflow.description}
              onChange={(event) => onWorkflowChange({ ...workflow, description: event.target.value })}
              rows={2}
              className="w-full resize-none rounded-lg border border-slate-200 bg-white p-3 text-xs leading-normal text-slate-600 outline-none transition duration-200 focus:border-primary"
            />
          </div>
        </div>

        <div className="mt-6 flex justify-end gap-2.5 border-t border-slate-100 pt-4">
          <Button onClick={onClose} className="h-8 rounded-lg border border-slate-200 bg-white px-3 text-xs font-bold text-slate-600 transition-all active:scale-95 hover:bg-slate-50">
            取消
          </Button>
          <Button onClick={onSave} className="h-8 rounded-lg border-transparent bg-primary px-4 text-xs font-bold text-white shadow-sm transition-all active:scale-95 hover:bg-primary/95">
            保存配置策略
          </Button>
        </div>
      </div>
    </div>
  );
}
