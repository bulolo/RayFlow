'use client';

import { useRef, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { Field, Modal, SelectField } from '@/components/ui';
import {
  exportSchedulerWorkflow, previewSchedulerWorkflowImport, importSchedulerWorkflow,
  getListSchedulerWorkflowsQueryKey,
  type SchedulerWorkflowBundle, type SchedulerWorkflowImportPreview,
} from '@/shared/api';
import { getErrorMessage } from '@/lib/error-message';
import type { Workflow } from '@/features/scheduler/types';

export function useSchedulerWorkflowTransfer(showToast: (message: string) => void, onImported: (name: string) => void) {
  const queryClient = useQueryClient();
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const busyRef = useRef(false);
  const [bundle, setBundle] = useState<SchedulerWorkflowBundle | null>(null);
  const [preview, setPreview] = useState<SchedulerWorkflowImportPreview | null>(null);
  const [name, setName] = useState('');
  const [fileName, setFileName] = useState('');
  const [mappings, setMappings] = useState<Record<string, number>>({});
  const [channel, setChannel] = useState('');
  const [error, setError] = useState('');
  const [jobSearch, setJobSearch] = useState<Record<string, string>>({});
  const [channelSearch, setChannelSearch] = useState('');

  const openImport = () => {
    if (busyRef.current) return;
    setBundle(null); setPreview(null); setError(''); setName(''); setFileName(''); setMappings({}); setChannel('');
    setJobSearch({}); setChannelSearch(''); setOpen(true);
  };
  const readFile = async (file?: File) => {
    if (!file || busyRef.current) return;
    busyRef.current = true; setBusy(true); setBundle(null); setPreview(null); setError(''); setFileName('');
    setJobSearch({}); setChannelSearch('');
    try {
      if (file.size > 2 * 1024 * 1024) throw new Error('文件不能超过 2 MB');
      const data = JSON.parse(await file.text()) as SchedulerWorkflowBundle;
      if (data?.format !== 'rayflow-scheduler-workflow' || data.formatVersion !== 1) throw new Error('不支持的工作流文件格式或版本');
      const result = await previewSchedulerWorkflowImport(data);
      const next: Record<string, number> = Object.create(null);
      for (const binding of data.bindings) {
        const candidates = result.jobs?.filter(j => j.name === binding.jobName && j.type === binding.jobType && (!binding.runtimeMode || j.runtimeMode === binding.runtimeMode)) ?? [];
        if (candidates.length === 1 && candidates[0].id) next[binding.nodeKey] = candidates[0].id;
      }
      const matchingChannels = result.channels?.filter(c => c.name === data.alertChannel?.name && c.type === data.alertChannel?.type) ?? [];
      setChannel(matchingChannels.length === 1 ? String(matchingChannels[0].id) : '');
      setFileName(file.name ?? '');
      setMappings(next); setName(data.workflow.workflowName); setBundle(data); setPreview(result);
    } catch (e) { setError(getErrorMessage(e, '读取工作流文件失败')); }
    finally { busyRef.current = false; setBusy(false); }
  };
  const exportWorkflow = async (workflow: Workflow) => {
    try {
      const data = await exportSchedulerWorkflow(workflow.id);
      const url = URL.createObjectURL(new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' }));
      const link = document.createElement('a');
      link.href = url; link.download = `${workflow.name.replace(/[\\/:*?"<>|]/g, '_')}.workflow.json`;
      document.body.appendChild(link); link.click(); link.remove();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
      showToast('工作流已导出，文件包含变量值，请妥善保管');
    } catch (e) { showToast(getErrorMessage(e, '导出工作流失败')); }
  };
  const missing = bundle?.bindings.filter(b => !Object.hasOwn(mappings, b.nodeKey)).length ?? 0;
  const nameConflict = Boolean(preview?.nameConflict && bundle && name.trim() === bundle.workflow.workflowName.trim());
  const submit = async () => {
    if (!bundle || busyRef.current || missing || nameConflict || !name.trim() || (bundle.alertChannel && !channel)) return;
    busyRef.current = true; setBusy(true); setError('');
    try {
      await importSchedulerWorkflow({ bundle, workflowName: name.trim(), jobMappings: mappings,
        alertChannelId: channel && channel !== 'none' ? Number(channel) : undefined, omitAlertChannel: channel === 'none' });
      setOpen(false);
      showToast('已导入为暂停、未发布的新工作流，请检查配置后发布');
      onImported(name.trim());
      void queryClient.invalidateQueries({ queryKey: getListSchedulerWorkflowsQueryKey() });
    } catch (e) { setError(getErrorMessage(e, '导入工作流失败')); }
    finally { busyRef.current = false; setBusy(false); }
  };

  return { openImport, exportWorkflow, importModal: (
    <Modal open={open} onOpenChange={setOpen} title="导入工作流" size="wide"
      description="导入配置并重新绑定当前工作空间的作业。不会创建作业、覆盖已有工作流或自动启动调度。"
      closeDisabled={busy} submitLoading={busy} submitLabel="导入为新工作流" onSubmit={submit}
      submitDisabled={!bundle || nameConflict || !name.trim() || missing > 0 || Boolean(bundle.alertChannel && !channel)}>
      <div className="space-y-5">
        <Field label="工作流 JSON 文件" type="file" accept=".json,application/json" disabled={busy}
          onChange={e => { void readFile(e.target.files?.[0]); e.target.value = ''; }} hint="支持版本 1，最大 2 MB。文件仅包含工作流配置，不包含作业代码、JAR 或执行记录。" />
        {fileName && <p className="break-all text-xs text-slate-500">已读取：{fileName}</p>}
        {error && <div role="alert" className="rounded-lg bg-red-50 p-3 text-sm text-red-700">{error}</div>}
        {bundle && preview && <>
          <div className="rounded-xl border border-slate-200 bg-slate-50 p-4 text-sm space-y-2">
            <div>{bundle.definition.nodes?.length ?? 0} 个节点 · {bundle.definition.edges?.length ?? 0} 条依赖 · {bundle.definition.variables?.length ?? 0} 个变量</div>
            <div className="text-slate-500">调度：{bundle.workflow.cron || '手动运行'} · 时区：{bundle.workflow.timezone || '使用默认时区'}</div>
            <div className="text-slate-500">导入状态：暂停、未发布。变量原值会保留，请在发布前检查环境相关配置。</div>
          </div>
          <Field label="新工作流名称" required value={name} maxLength={256} disabled={busy} onChange={e => setName(e.target.value)}
            hint={nameConflict ? '当前工作空间已有同名工作流，请修改名称。' : '导入会生成新的工作流 ID。'} />
          <section className="space-y-3">
            {bundle.bindings.length === 0 && <p className="text-sm text-amber-700">此文件没有节点，可以导入为草稿；添加节点后才能发布和运行。</p>}
            <div className="flex justify-between text-sm font-semibold"><span>作业映射</span><span className={missing ? 'text-amber-600' : 'text-emerald-600'}>{missing ? `${missing} 个节点待选择` : '映射已完整'}</span></div>
            <p className="text-xs text-slate-500">同名、同类型及运行模式的唯一作业已预选，请确认。Shell 作业需要在当前环境已有发布版本。</p>
            {bundle.bindings.map(binding => <div key={binding.nodeKey} className="rounded-xl border border-slate-200 p-4">
              <div className="mb-3 text-sm font-medium">{binding.nodeKey} · {binding.jobName} <span className="text-xs text-slate-500">{binding.jobType} {binding.runtimeMode === 'STREAMING' ? '流任务' : binding.runtimeMode === 'BATCH' ? '批任务' : ''}</span></div>
              <SelectField label="目标作业" required disabled={busy} value={Object.hasOwn(mappings, binding.nodeKey) ? String(mappings[binding.nodeKey]) : ''}
                searchValue={Object.hasOwn(jobSearch, binding.nodeKey) ? jobSearch[binding.nodeKey] : ''} onSearchChange={value => setJobSearch(old => ({ ...old, [binding.nodeKey]: value }))} searchPlaceholder="搜索目标作业"
                onValueChange={value => { setMappings(old => ({ ...old, [binding.nodeKey]: Number(value) })); setJobSearch(old => ({ ...old, [binding.nodeKey]: '' })); }}
                options={(preview.jobs ?? []).filter(j => j.type === binding.jobType && (!binding.runtimeMode || j.runtimeMode === binding.runtimeMode) && (j.id === mappings[binding.nodeKey] || j.name?.toLowerCase().includes((Object.hasOwn(jobSearch, binding.nodeKey) ? jobSearch[binding.nodeKey] : '').toLowerCase()))).map(j => ({ value: String(j.id), label: `${j.name} · ID ${j.id}` }))} />
            </div>)}
          </section>
          {bundle.alertChannel && <SelectField label={`告警渠道 · 来源：${bundle.alertChannel.name}`} required disabled={busy} value={channel} onValueChange={value => { setChannel(value); setChannelSearch(''); }}
            searchValue={channelSearch} onSearchChange={setChannelSearch}
            options={[{ value: 'none', label: '不绑定告警渠道' }, ...(preview.channels ?? []).filter(c => c.type === bundle.alertChannel?.type && (String(c.id) === channel || c.name?.toLowerCase().includes(channelSearch.toLowerCase()))).map(c => ({ value: String(c.id), label: `${c.name} · ${c.type}` }))]} />}
        </>}
      </div>
    </Modal>
  ) };
}
