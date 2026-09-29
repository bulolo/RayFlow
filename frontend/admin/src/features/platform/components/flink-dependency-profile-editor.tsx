'use client';

import { useState } from 'react';
import { useMutation } from '@tanstack/react-query';
import { toast } from 'sonner';
import { Button, Modal } from '@/components/ui';
import { type DependencyArtifact, type DependencyProfile, saveFlinkDependencyProfile } from '@/shared/api/flink-dependencies';
import { getErrorMessage } from '@/lib/error-message';

const inputClass = 'mt-1 h-9 w-full rounded border border-border bg-white px-2 text-sm disabled:bg-slate-50';
const blankComponent = (): DependencyArtifact => ({ id: '', name: '', groupId: '', version: '', purpose: '', loadTarget: 'FLINK_LIB' });

export function FlinkDependencyProfileEditor({ initial, create, onClose, onSaved }: {
  initial: DependencyProfile; create: boolean; onClose: () => void; onSaved: (profile: DependencyProfile) => Promise<void>;
}) {
  const [draft, setDraft] = useState(initial);
  const mutation = useMutation({
    mutationFn: () => saveFlinkDependencyProfile(draft, create),
    onSuccess: async (profile) => { toast.success('依赖档案已保存，可勾选组件进行发布'); await onSaved(profile); onClose(); },
    onError: (error) => toast.error(getErrorMessage(error, '保存依赖档案失败')),
  });
  function updateComponent(index: number, patch: Partial<DependencyArtifact>) {
    setDraft((p) => ({ ...p, components: p.components.map((a, i) => i === index ? { ...a, ...patch } : a) }));
  }
  const validLine = /^(?:0|[1-9][0-9]{0,2})\.(?:0|[1-9][0-9]{0,2})\.x$/.test(draft.flinkVersion);
  const valid = validLine && /^(?:0|[1-9][0-9]{0,2})\.(?:0|[1-9][0-9]{0,2})\.(?:0|[1-9][0-9]{0,5})$/.test(draft.minimumFlinkVersion)
    && draft.minimumFlinkVersion.startsWith(draft.flinkVersion.slice(0, -1))
    && !(draft.flinkVersion === '2.2.x' && draft.minimumFlinkVersion === '2.2.0')
    && draft.label.trim().length > 0 && draft.components.length <= 100
    && new Set(draft.components.map((a) => a.id)).size === draft.components.length
    && draft.components.every((a) => a.name.trim() && /^[A-Za-z0-9][A-Za-z0-9._-]{0,127}$/.test(a.id) && !a.id.includes('..')
      && /^[A-Za-z0-9_-]+(?:\.[A-Za-z0-9_-]+)*$/.test(a.groupId)
      && /^[0-9][A-Za-z0-9._+-]{0,63}$/.test(a.version) && !a.version.includes('..'));
  return <Modal open onOpenChange={(open) => { if (!open) onClose(); }} title={create ? '新增 Flink 版本线' : '维护依赖档案'} size="wide"
    submitLabel="保存档案" submitDisabled={!valid} submitLoading={mutation.isPending} closeDisabled={mutation.isPending} onSubmit={() => mutation.mutate()}>
    <fieldset disabled={mutation.isPending} className="space-y-5">
      <div className="grid gap-4 sm:grid-cols-3">
        <label className="text-sm">Flink 版本线<input className={inputClass} aria-label="Flink 版本线" placeholder="2.4.x" value={draft.flinkVersion} disabled={!create} maxLength={16}
          onChange={(e) => { const line = e.target.value.trim(); setDraft((p) => ({ ...p, id: `flink-${line}`, flinkVersion: line, label: `Flink ${line}`, minimumFlinkVersion: line === '2.2.x' ? '2.2.1' : line.replace(/\.x$/, '.0') })); }} /></label>
        <label className="text-sm">最低支持版本<input className={inputClass} aria-label="最低支持版本" value={draft.minimumFlinkVersion} maxLength={16} onChange={(e) => setDraft({ ...draft, minimumFlinkVersion: e.target.value.trim() })} /></label>
        <label className="text-sm">显示名称<input className={inputClass} aria-label="显示名称" value={draft.label} maxLength={128} onChange={(e) => setDraft({ ...draft, label: e.target.value })} /></label>
      </div>
      <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={draft.available} onChange={(e) => setDraft({ ...draft, available: e.target.checked, reason: e.target.checked ? '' : draft.reason })} />启用该版本线的依赖操作</label>
      {!draft.available ? <label className="block text-sm">停用说明<input className={inputClass} value={draft.reason} maxLength={500} onChange={(e) => setDraft({ ...draft, reason: e.target.value })} /></label> : null}
      <p className="text-xs text-muted-foreground">组件从 Maven Central 下载并校验，安装到 Flink lib。请填写适配此 Flink 版本线的组件坐标；文件校验不代表运行兼容性验证。保存后再勾选需要的组件发布。</p>
      <div className="flex items-center justify-between"><h3 className="text-sm font-semibold">依赖组件（{draft.components.length}）</h3><Button size="sm" disabled={draft.components.length >= 100} onClick={() => setDraft({ ...draft, components: [...draft.components, blankComponent()] })}>添加组件</Button></div>
      <div className="space-y-3">{draft.components.map((a, i) => {
        const existing = !create && initial.components.some((c) => c.id === a.id && c.id !== '');
        return <div key={i} className="rounded-lg border border-border p-3">
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <label className="text-xs">组件名称<input aria-label={`组件 ${i + 1} 名称`} className={inputClass} value={a.name} maxLength={128} onChange={(e) => updateComponent(i, { name: e.target.value })} /></label>
            <label className="text-xs">groupId<input aria-label={`组件 ${i + 1} groupId`} className={inputClass} value={a.groupId} disabled={existing} maxLength={200} onChange={(e) => updateComponent(i, { groupId: e.target.value.trim() })} /></label>
            <label className="text-xs">artifactId<input aria-label={`组件 ${i + 1} artifactId`} className={inputClass} value={a.id} disabled={existing} maxLength={128} onChange={(e) => updateComponent(i, { id: e.target.value.trim() })} /></label>
            <label className="text-xs">版本<input aria-label={`组件 ${i + 1} 版本`} className={inputClass} value={a.version} maxLength={64} onChange={(e) => updateComponent(i, { version: e.target.value.trim() })} /></label>
          </div>
          <div className="mt-3 flex items-end gap-3"><label className="flex-1 text-xs">用途<input className={inputClass} value={a.purpose ?? ''} maxLength={500} onChange={(e) => updateComponent(i, { purpose: e.target.value })} /></label>
            <Button size="sm" variant="ghost" onClick={() => setDraft({ ...draft, components: draft.components.filter((_, index) => index !== i) })}>移除组件 {i + 1}</Button></div>
        </div>;
      })}</div>
      <p className="text-xs text-muted-foreground">已有下载或发布记录的组件不能移除，以保留历史依赖。调整版本后，只有勾选并发布该组件才会更新运行时清单。</p>
    </fieldset>
  </Modal>;
}
