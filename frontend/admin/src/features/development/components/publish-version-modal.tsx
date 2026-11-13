'use client';

import { useState } from 'react';
import { Modal, Textarea } from '@/components/ui';

export function PublishVersionModal({ jobNames, submitting, onClose, onConfirm }: {
  jobNames: string[];
  submitting: boolean;
  onClose: () => void;
  onConfirm: (remark: string) => Promise<void>;
}) {
  const [remark, setRemark] = useState('');
  const batch = jobNames.length > 1;

  return (
    <Modal
      open
      title={batch ? '批量发布版本' : '发布版本'}
      description={batch
        ? `将为选中的 ${jobNames.length} 个作业发布新版本，发布内容会保存为每个版本的备注。`
        : `为作业「${jobNames[0]}」发布新版本，发布内容会保存为版本备注。`}
      onOpenChange={(open) => { if (!open) onClose(); }}
      onSubmit={() => onConfirm(remark.trim())}
      submitLabel={submitting ? '发布中' : '确认发布'}
      submitLoading={submitting}
      closeDisabled={submitting}
      size="compact"
    >
      <div className="space-y-4">
        {batch ? (
          <ul className="max-h-32 space-y-1 overflow-y-auto rounded-lg border border-border-subtle bg-slate-50 px-3 py-2 text-xs text-slate-600">
            {jobNames.map((name, index) => <li key={index} className="break-words">{name}</li>)}
          </ul>
        ) : null}
        <Textarea
          label="发布内容（可选）"
          placeholder="例如：调整 SQL 逻辑、更新依赖 JAR、修改运行配置"
          value={remark}
          onChange={(event) => setRemark(event.target.value)}
          disabled={submitting}
          rows={4}
        />
      </div>
    </Modal>
  );
}
