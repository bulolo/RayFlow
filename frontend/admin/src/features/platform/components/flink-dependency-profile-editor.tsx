'use client';

import { useState } from 'react';
import { useMutation } from '@tanstack/react-query';
import { toast } from '@/lib/toast';
import { Badge, Button, ConfirmModal, Modal } from '@/components/ui';
import {
  createFlinkDependencyProfile,
  deleteFlinkDependencyProfile,
  updateFlinkDependencyProfile,
  type FlinkDependencyArtifact,
  type FlinkDependencyProfile,
} from '@/shared/api';
import { getErrorMessage } from '@/lib/error-message';
import { dependencyFromMavenCentralLink } from '../lib/maven-artifact-link';

const inputClass = 'mt-1.5 h-9 w-full rounded-lg border border-border bg-white px-3 text-sm outline-none focus:border-primary focus:ring-2 focus:ring-primary/10 disabled:bg-slate-50 disabled:text-muted-foreground';
const blankComponent = (): FlinkDependencyArtifact => ({ id: '', name: '', groupId: '', version: '', purpose: '', loadTarget: 'FLINK_LIB' });

export function FlinkDependencyProfileEditor({ initial, create, onClose, onSaved, onDeleted }: {
  initial: FlinkDependencyProfile; create: boolean; onClose: () => void; onSaved: (profile: FlinkDependencyProfile) => Promise<void>; onDeleted?: () => Promise<void>;
}) {
  const [draft, setDraft] = useState(initial);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [quickAddOpen, setQuickAddOpen] = useState(false);
  const [mavenLink, setMavenLink] = useState('');
  const [mavenLinkError, setMavenLinkError] = useState('');
  const [focusComponentIndex, setFocusComponentIndex] = useState<number | null>(null);
  const preset = ['flink-2.2.x', 'flink-2.3.x'].includes(initial.id);
  const deletion = useMutation({
    mutationFn: () => deleteFlinkDependencyProfile(initial.id),
    onSuccess: async () => { toast.success('版本线已删除'); await onDeleted?.(); onClose(); },
    onError: (error) => toast.error(getErrorMessage(error, '删除版本线失败')),
  });
  const mutation = useMutation({
    mutationFn: () => create
      ? createFlinkDependencyProfile(draft)
      : updateFlinkDependencyProfile(initial.id, draft),
    onSuccess: async (profile) => { toast.success('依赖档案已保存，可勾选组件进行发布'); await onSaved(profile); onClose(); },
    onError: (error) => toast.error(getErrorMessage(error, '保存依赖档案失败')),
  });
  function updateComponent(index: number, patch: Partial<FlinkDependencyArtifact>) {
    setDraft((p) => ({ ...p, components: p.components.map((a, i) => i === index ? { ...a, ...patch } : a) }));
  }
  function addFromMavenLink() {
    try {
      if (draft.components.length >= 100) {
        throw new Error('每条版本线最多添加 100 个组件');
      }
      const component = dependencyFromMavenCentralLink(mavenLink);
      if (draft.components.some((item) => item.id === component.id)) {
        throw new Error(`artifactId「${component.id}」已存在；同一版本线内不能重复添加`);
      }
      setFocusComponentIndex(draft.components.length);
      setDraft((current) => ({ ...current, components: [...current.components, component] }));
      setMavenLink('');
      setMavenLinkError('');
      setQuickAddOpen(false);
    } catch (error) {
      setMavenLinkError(getErrorMessage(error, '解析 Maven 链接失败'));
    }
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
  const busy = mutation.isPending || deletion.isPending;
  return <><Modal open onOpenChange={(open) => { if (!open) onClose(); }} title={create ? '新增 Flink 版本线' : '维护版本与组件'} size="wide"
    description="在这里统一维护版本线与组件版本。保存配置后，再按需准备或发布文件。"
    submitLabel="保存档案" submitDisabled={!valid || busy} submitLoading={mutation.isPending} closeDisabled={busy} onSubmit={() => mutation.mutate()}>
    <fieldset disabled={busy} className="space-y-6">
      <section className="rounded-xl border border-border bg-slate-50/60 p-4 sm:p-5">
        <div className="mb-4 flex items-center gap-2"><h3 className="text-sm font-semibold">版本信息</h3>{!create ? <Badge>{preset ? '预置版本线' : '自定义版本线'}</Badge> : null}</div>
        <div className="grid gap-4 sm:grid-cols-3">
          <label className="text-xs font-medium text-muted-foreground">Flink 版本线<input className={inputClass} aria-label="Flink 版本线" placeholder="2.4.x" value={draft.flinkVersion} disabled={!create} maxLength={16}
            onChange={(e) => { const line = e.target.value.trim(); setDraft((p) => ({ ...p, id: `flink-${line}`, flinkVersion: line, label: `Flink ${line}`, minimumFlinkVersion: line === '2.2.x' ? '2.2.1' : line.replace(/\.x$/, '.0') })); }} /></label>
          <label className="text-xs font-medium text-muted-foreground">最低支持版本<input className={inputClass} aria-label="最低支持版本" value={draft.minimumFlinkVersion} maxLength={16} onChange={(e) => setDraft({ ...draft, minimumFlinkVersion: e.target.value.trim() })} /></label>
          <label className="text-xs font-medium text-muted-foreground">显示名称<input className={inputClass} aria-label="显示名称" value={draft.label} maxLength={128} onChange={(e) => setDraft({ ...draft, label: e.target.value })} /></label>
        </div>
        <div className="mt-4 border-t border-border pt-4">
          <label className="flex items-center gap-2 text-sm font-medium"><input type="checkbox" className="accent-primary" checked={draft.available} onChange={(e) => setDraft({ ...draft, available: e.target.checked, reason: e.target.checked ? '' : draft.reason })} />启用该版本线的依赖操作</label>
          <p className="mt-1 text-xs leading-5 text-muted-foreground">停用后保留配置和历史记录，不再允许准备或发布；已有作业继续使用原资源。</p>
          {!draft.available ? <label className="mt-3 block text-xs font-medium text-muted-foreground">停用说明<input className={inputClass} value={draft.reason} maxLength={500} onChange={(e) => setDraft({ ...draft, reason: e.target.value })} /></label> : null}
        </div>
      </section>
      <section className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3"><div><h3 className="text-sm font-semibold">依赖组件 <span className="ml-1 font-normal text-muted-foreground">{draft.components.length} / 100</span></h3><p className="mt-1 text-xs text-muted-foreground">粘贴 Maven Central 组件页或主 JAR 链接，自动填入组件坐标。</p></div><div className="flex items-center gap-3"><button type="button" className="text-sm font-medium text-primary underline underline-offset-4 hover:text-primary/80" disabled={draft.components.length >= 100} onClick={() => { setQuickAddOpen((open) => !open); setMavenLinkError(''); }}>从 Maven Central 链接添加</button><Button size="sm" variant="secondary" onClick={() => { setFocusComponentIndex(draft.components.length); setDraft((current) => ({ ...current, components: [...current.components, blankComponent()] })); }} disabled={draft.components.length >= 100}>添加组件</Button></div></div>
        {quickAddOpen ? <div className="rounded-xl border border-primary/20 bg-primary/[0.03] p-4"><label className="block text-xs font-medium text-foreground">Maven Central 组件链接<input aria-label="Maven Central 组件链接" className={inputClass} autoFocus value={mavenLink} placeholder="https://central.sonatype.com/artifact/组织/组件/版本" onChange={(event) => { setMavenLink(event.target.value); setMavenLinkError(''); }} onKeyDown={(event) => { if (event.key === 'Enter') { event.preventDefault(); addFromMavenLink(); } }} /></label><div className="mt-3 flex flex-wrap items-center justify-between gap-3"><p className="text-xs text-muted-foreground">支持 Maven Central 组件页或主 JAR 链接。自动识别坐标；名称和用途可在添加后补充，保存档案后生效。</p><Button type="button" size="sm" onClick={addFromMavenLink} disabled={!mavenLink.trim() || draft.components.length >= 100}>解析并添加</Button></div>{mavenLinkError ? <p role="alert" className="mt-2 text-xs text-rose-600">{mavenLinkError}</p> : null}</div> : null}
        {!draft.components.length ? <div className="rounded-xl border border-dashed border-border py-8 text-center text-sm text-muted-foreground">尚未配置组件。可粘贴 Maven Central JAR 链接快速添加，或手动录入。</div> : null}
        <div className="space-y-4">{draft.components.map((a, i) => ({ artifact: a, index: i })).reverse().map(({ artifact: a, index: i }, displayIndex) => {
          const existing = !create && initial.components.some((c) => c.id === a.id && c.id !== '');
          return <section key={i} className="overflow-hidden rounded-xl border border-border">
            <div className="flex items-center justify-between gap-3 border-b border-border-subtle bg-slate-50/70 px-4 py-2"><span className="text-xs font-medium text-muted-foreground">组件 {String(displayIndex + 1).padStart(2, '0')}</span><Button size="sm" variant="ghost" className="h-7 text-xs text-rose-600" onClick={() => setDraft({ ...draft, components: draft.components.filter((_, index) => index !== i) })}>移除组件 {displayIndex + 1}</Button></div>
            <div className="grid gap-4 p-4 sm:grid-cols-2 lg:grid-cols-3">
              <label className="text-xs font-medium text-muted-foreground lg:col-span-2">组件名称<input aria-label={`组件 ${displayIndex + 1} 名称`} className={inputClass} autoFocus={i === focusComponentIndex} value={a.name} maxLength={128} onChange={(e) => updateComponent(i, { name: e.target.value })} /></label>
              <label className="text-xs font-semibold text-foreground">组件版本<input aria-label={`组件 ${displayIndex + 1} 版本`} className={`${inputClass} font-mono`} value={a.version} maxLength={64} onChange={(e) => updateComponent(i, { version: e.target.value.trim() })} /></label>
              <label className="text-xs font-medium text-muted-foreground">groupId<input aria-label={`组件 ${displayIndex + 1} groupId`} className={`${inputClass} font-mono text-xs`} value={a.groupId} disabled={existing} maxLength={200} onChange={(e) => updateComponent(i, { groupId: e.target.value.trim() })} /></label>
              <label className="text-xs font-medium text-muted-foreground lg:col-span-2">artifactId<input aria-label={`组件 ${displayIndex + 1} artifactId`} className={`${inputClass} font-mono text-xs`} value={a.id} disabled={existing} maxLength={128} onChange={(e) => updateComponent(i, { id: e.target.value.trim() })} /></label>
              <label className="text-xs font-medium text-muted-foreground sm:col-span-2 lg:col-span-3">用途<input className={inputClass} value={a.purpose ?? ''} maxLength={500} placeholder="说明该组件的使用场景" onChange={(e) => updateComponent(i, { purpose: e.target.value })} /></label>
            </div>
          </section>;
        })}</div>
        <p className="rounded-lg bg-slate-50 p-3 text-xs leading-5 text-muted-foreground">文件校验不代表运行兼容性验证。已有下载或发布记录的组件不能移除；保存配置不会自动发布文件，也不会替换旧作业引用。</p>
      </section>
      {!create ? <section className="flex flex-wrap items-center justify-between gap-3 border-t border-border pt-4"><div><h3 className="text-sm font-medium">版本线管理</h3><p className="mt-1 max-w-2xl text-xs leading-5 text-muted-foreground">{preset ? '预置版本线不能删除，可通过上方开关停用。' : '仅尚未使用的自定义版本线可以删除；已有任务、资源或运行时记录时请停用并保留历史。'}</p></div><Button size="sm" variant="secondary" className="text-rose-600" disabled={preset || busy} onClick={() => setConfirmDelete(true)}>删除版本线</Button></section> : null}
    </fieldset>
  </Modal>
  <ConfirmModal open={confirmDelete} title="删除版本线" size="md" tone="danger" confirmLabel="确认删除" loading={deletion.isPending} onClose={() => setConfirmDelete(false)} onConfirm={() => deletion.mutate()}
    description={<div className="space-y-3"><p>删除 <strong className="text-foreground">{initial.label}</strong> 的配置。仅支持尚未使用的自定义版本线，执行时会检查任务、文件、资源和运行时记录。</p><p>已有历史记录时会拒绝删除，请改为停用。此操作不会删除 JAR 文件或作业。</p></div>} />
  </>;
}
