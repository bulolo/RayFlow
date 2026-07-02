'use client';

import { History, Save } from 'lucide-react';
import { Badge, Button, Textarea } from '@/components/ui';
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
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/25 p-4 backdrop-blur-[4px] animate-in fade-in duration-200">
      <div className="w-full max-w-lg rounded-xl border border-border-subtle bg-white p-6 shadow-modal animate-in zoom-in-95 duration-200">
        <div className="mb-4 flex items-center justify-between border-b border-border-subtle pb-3">
          <div className="flex items-center gap-2">
            <History className="h-4.5 w-4.5 text-primary" />
            <h2 className="text-base font-bold text-foreground">工作流历史版本快照</h2>
          </div>
          <Badge tone="neutral" className="text-xs font-bold">{workflow.name}</Badge>
        </div>

        <div className="max-h-[320px] space-y-3 overflow-y-auto pr-1">
          {versions.length === 0 ? (
            <div className="py-8 text-center text-xs italic text-muted-foreground">暂无历史保存的版本快照记录</div>
          ) : (
            versions.map((snapshot, index) => (
              <div key={index} className="flex items-center justify-between gap-4 rounded-lg border border-border-subtle bg-zinc-50/50 p-3 transition-all hover:bg-white">
                <div>
                  <div className="flex items-center gap-2">
                    <Badge tone="info" className="text-xs font-bold">{snapshot.version}</Badge>
                    <span className="text-xs font-semibold text-muted-foreground">{snapshot.time}</span>
                  </div>
                  <p className="mt-1 text-xs font-medium text-foreground">{snapshot.remark}</p>
                  <span className="mt-1 block text-[11px] font-medium text-muted-foreground">包含节点数: {snapshot.nodes.length} 个 | 连线数: {snapshot.edges.length} 条</span>
                </div>
                <Button onClick={() => onRollback(snapshot)} variant="secondary" size="sm" className="shrink-0">
                  回滚此版本
                </Button>
              </div>
            ))
          )}
        </div>

        <div className="mt-6 flex justify-end border-t border-border-subtle pt-4">
          <Button onClick={onClose} variant="secondary" size="sm">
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
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/25 p-4 backdrop-blur-[4px] animate-in fade-in duration-200">
      <div className="w-full max-w-sm rounded-xl border border-border-subtle bg-white p-6 shadow-modal animate-in zoom-in-95 duration-200">
        <h2 className="flex items-center gap-1.5 text-base font-bold text-foreground">
          <Save className="h-4 w-4 text-primary" />
          保存新版本快照
        </h2>
        <p className="mt-2 text-xs leading-relaxed text-muted-foreground">
          本次保存将生成新的快照节点记录，请输入备注以记录本次工作流拓扑的修改背景。
        </p>
        <div className="mt-4">
          <Textarea
            label="版本修改备注"
            value={versionRemark}
            onChange={(event) => onRemarkChange(event.target.value)}
            placeholder="例如：添加了支付流水明细层作业，配置了容错重试"
            rows={2}
          />
        </div>
        <div className="mt-5 flex justify-end gap-2.5 border-t border-border-subtle pt-4">
          <Button onClick={onClose} variant="secondary" size="sm">
            取消
          </Button>
          <Button onClick={onConfirm} variant="primary" size="sm">
            保存并创建版本
          </Button>
        </div>
      </div>
    </div>
  );
}
