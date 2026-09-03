'use client';

import { Database, Loader2, Play, RefreshCw, Save, Search, Unplug } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { toast } from 'sonner';
import {
  deleteStreamParkMigrationSource,
  getStreamParkMigrationSource,
  listStreamParkSourceJobs,
  migrateStreamParkJobs,
  saveStreamParkMigrationSource,
  testStreamParkMigrationSource,
  type StreamParkMigrationSourceRequest,
  type StreamParkSourceJobResponse,
} from '@/shared/api';
import { Button, ConfirmModal, Field, Modal } from '@/components/ui';
import { getErrorMessage } from '@/lib/error-message';

const EMPTY_SOURCE: StreamParkMigrationSourceRequest = {
  host: '',
  port: 3306,
  databaseName: 'streampark',
  username: '',
  password: '',
};
const MAX_MIGRATION_JOBS = 2000;

export function StreamParkMigrationModal({
  open,
  onOpenChange,
  workspaceKey,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  workspaceKey?: string | null;
}) {
  const [source, setSource] = useState<StreamParkMigrationSourceRequest>(EMPTY_SOURCE);
  const [configured, setConfigured] = useState(false);
  const [jobs, setJobs] = useState<StreamParkSourceJobResponse[]>([]);
  const [selected, setSelected] = useState<Set<string>>(() => new Set());
  const [keyword, setKeyword] = useState('');
  const [busy, setBusy] = useState<'load' | 'save' | 'test' | 'migrate' | 'clear' | null>(null);
  const [confirmation, setConfirmation] = useState<'clear' | 'migrate' | null>(null);

  useEffect(() => {
    if (!open) return undefined;
    let active = true;
    const timer = window.setTimeout(async () => {
      setBusy('load');
      setSource(EMPTY_SOURCE);
      setConfigured(false);
      setJobs([]);
      setSelected(new Set());
      setKeyword('');
      setConfirmation(null);
      try {
        const value = await getStreamParkMigrationSource();
        if (!active) return;
        if (value) {
          setSource({
            host: value.host ?? '',
            port: value.port ?? 3306,
            databaseName: value.databaseName ?? 'streampark',
            username: value.username ?? '',
            password: '',
          });
          setConfigured(true);
        } else {
          setSource(EMPTY_SOURCE);
          setConfigured(false);
        }
      } catch (error) {
        if (active) toast.error(getErrorMessage(error, '读取 StreamPark 来源失败'));
      } finally {
        if (active) setBusy(null);
      }
    }, 0);
    return () => {
      active = false;
      window.clearTimeout(timer);
    };
  }, [open, workspaceKey]);

  async function saveSource() {
    setBusy('save');
    try {
      await saveStreamParkMigrationSource(source);
      setSource((current) => ({ ...current, password: '' }));
      setConfigured(true);
      setJobs([]);
      setSelected(new Set());
      toast.success('StreamPark 数据库来源已保存');
    } catch (error) {
      toast.error(getErrorMessage(error, '保存 StreamPark 来源失败'));
    } finally {
      setBusy(null);
    }
  }

  async function testAndLoad() {
    setBusy('test');
    try {
      const total = await testStreamParkMigrationSource();
      const values = await listStreamParkSourceJobs();
      setJobs(values);
      setSelected(new Set());
      toast.success(`连接成功，共读取到 ${total} 个作业`);
    } catch (error) {
      toast.error(getErrorMessage(error, '连接或读取 StreamPark 作业失败'));
    } finally {
      setBusy(null);
    }
  }

  async function clearSource() {
    setBusy('clear');
    try {
      await deleteStreamParkMigrationSource();
      setSource(EMPTY_SOURCE);
      setConfigured(false);
      setJobs([]);
      setSelected(new Set());
      setConfirmation(null);
      toast.success('已清空 StreamPark 数据库来源');
    } catch (error) {
      toast.error(getErrorMessage(error, '清空 StreamPark 来源失败'));
    } finally {
      setBusy(null);
    }
  }

  async function migrateSelected() {
    const jobNames = [...selected];
    if (!jobNames.length) return;
    setBusy('migrate');
    try {
      const result = await migrateStreamParkJobs({ jobNames });
      setConfirmation(null);
      toast.success(`迁移完成，共处理 ${result.migratedCount ?? jobNames.length} 个作业`);
    } catch (error) {
      toast.error(getErrorMessage(error, '迁移 StreamPark 作业失败'));
    } finally {
      setBusy(null);
    }
  }

  const visibleJobs = useMemo(() => {
    const value = keyword.trim().toLowerCase();
    if (!value) return jobs;
    return jobs.filter((job) => `${job.jobName ?? ''} ${job.tags ?? ''} ${job.description ?? ''}`.toLowerCase().includes(value));
  }, [jobs, keyword]);
  const allVisibleSelected = visibleJobs.length > 0
    && visibleJobs.every((job) => job.jobName && selected.has(job.jobName));
  const visibleUnselectedCount = visibleJobs.filter((job) => job.jobName && !selected.has(job.jobName)).length;
  const canToggleAllVisible = allVisibleSelected || selected.size + visibleUnselectedCount <= MAX_MIGRATION_JOBS;

  function toggleJob(jobName?: string) {
    if (!jobName) return;
    if (!selected.has(jobName) && selected.size >= MAX_MIGRATION_JOBS) {
      toast.error(`单次最多迁移 ${MAX_MIGRATION_JOBS} 个作业`);
      return;
    }
    setSelected((current) => {
      const next = new Set(current);
      if (next.has(jobName)) next.delete(jobName);
      else next.add(jobName);
      return next;
    });
  }

  function toggleVisible() {
    setSelected((current) => {
      const next = new Set(current);
      for (const job of visibleJobs) {
        if (!job.jobName) continue;
        if (allVisibleSelected) next.delete(job.jobName); else next.add(job.jobName);
      }
      return next;
    });
  }

  return <><Modal
    open={open}
    onOpenChange={(nextOpen) => {
      if (!nextOpen) setConfirmation(null);
      onOpenChange(nextOpen);
    }}
    title="StreamPark 迁移"
    description="配置当前工作空间可访问的 StreamPark MySQL 数据库，选择来源作业并直接迁移。"
    size="wide"
    showSubmit={false}
    cancelLabel="关闭"
  >
    <div className="space-y-5">
      <section className="rounded-xl border border-border bg-slate-50 p-4">
        <div className="mb-4 flex items-center justify-between gap-3">
          <div>
            <h3 className="flex items-center gap-2 text-sm font-bold"><Database className="h-4 w-4 text-primary" />数据库来源</h3>
            <p className="mt-1 text-xs text-muted-foreground">地址只填写后端容器可访问的 Host 或域名，不填写 jdbc:mysql:// 路径。</p>
          </div>
          {configured ? <span className="rounded-full bg-emerald-100 px-2.5 py-1 text-xs font-bold text-emerald-700">已配置</span> : null}
        </div>
        <div className="grid gap-3 md:grid-cols-2 lg:grid-cols-5">
          <div className="lg:col-span-2"><Field label="Host / 域名" required value={source.host} placeholder="host.docker.internal" onChange={(event) => setSource({ ...source, host: event.target.value })} /></div>
          <Field label="端口" required type="number" min={1} max={65535} value={source.port} onChange={(event) => setSource({ ...source, port: Number(event.target.value) })} />
          <Field label="数据库" required value={source.databaseName} onChange={(event) => setSource({ ...source, databaseName: event.target.value })} />
          <Field label="用户名" required value={source.username} onChange={(event) => setSource({ ...source, username: event.target.value })} />
          <div className="lg:col-span-2"><Field label="密码" type="password" value={source.password ?? ''} placeholder={configured ? '留空表示不修改' : '请输入数据库密码'} onChange={(event) => setSource({ ...source, password: event.target.value })} /></div>
        </div>
        <div className="mt-4 flex flex-wrap justify-end gap-2">
          {configured ? <Button variant="ghost" className="text-rose-600" disabled={Boolean(busy)} onClick={() => setConfirmation('clear')}><Unplug className="h-4 w-4" />清空配置</Button> : null}
          <Button disabled={Boolean(busy) || !source.host.trim() || !source.databaseName.trim() || !source.username.trim() || source.port < 1 || source.port > 65535} onClick={() => void saveSource()}>{busy === 'save' ? <Loader2 className="h-4 w-4 animate-spin" /> : <Save className="h-4 w-4" />}保存来源</Button>
          <Button variant="primary" disabled={Boolean(busy) || !configured} onClick={() => void testAndLoad()}>{busy === 'test' ? <Loader2 className="h-4 w-4 animate-spin" /> : <RefreshCw className="h-4 w-4" />}测试并读取作业</Button>
        </div>
      </section>

      <section className="overflow-hidden rounded-xl border border-border">
        <div className="flex flex-wrap items-center gap-3 border-b border-border bg-white px-4 py-3">
          <div className="font-bold">来源作业 <span className="ml-1 text-xs font-medium text-muted-foreground">共 {jobs.length} 个，已选 {selected.size} 个；单次最多 {MAX_MIGRATION_JOBS} 个</span></div>
          <label className="relative ml-auto min-w-56">
            <Search className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-muted-foreground" />
            <input className="h-9 w-full rounded-lg border border-border pl-9 pr-3 text-sm outline-none focus:border-primary" value={keyword} placeholder="搜索作业或标签" onChange={(event) => setKeyword(event.target.value)} />
          </label>
          <Button variant="primary" disabled={Boolean(busy) || selected.size === 0} onClick={() => setConfirmation('migrate')}>{busy === 'migrate' ? <Loader2 className="h-4 w-4 animate-spin" /> : <Play className="h-4 w-4" />}迁移选中作业</Button>
        </div>
        {!jobs.length ? <div className="py-12 text-center text-sm text-muted-foreground">保存来源后，点击“测试并读取作业”预览可迁移内容。</div> : <div className="max-h-[42vh] overflow-auto">
          <table className="w-full text-left text-sm">
            <thead className="sticky top-0 bg-slate-50 text-xs text-muted-foreground"><tr><th className="w-12 px-4 py-3"><input type="checkbox" aria-label="选择当前列表全部作业" disabled={!canToggleAllVisible} checked={allVisibleSelected} onChange={toggleVisible} /></th><th className="px-3 py-3">作业</th><th className="px-3 py-3">类型</th><th className="px-3 py-3">标签</th><th className="px-3 py-3">并行度</th></tr></thead>
            <tbody className="divide-y divide-border-subtle">{visibleJobs.map((job) => <tr key={job.jobName} className="hover:bg-slate-50"><td className="px-4 py-3"><input type="checkbox" aria-label={`选择 ${job.jobName}`} checked={Boolean(job.jobName && selected.has(job.jobName))} onChange={() => toggleJob(job.jobName)} /></td><td className="px-3 py-3"><div className="font-semibold">{job.jobName}</div>{job.description ? <div className="mt-1 max-w-xl truncate text-xs text-muted-foreground">{job.description}</div> : null}</td><td className="px-3 py-3">{job.jobType}</td><td className="px-3 py-3 text-xs text-muted-foreground">{job.tags || '-'}</td><td className="px-3 py-3">{job.parallelism ?? 1}</td></tr>)}</tbody>
          </table>
          {!visibleJobs.length ? <div className="py-10 text-center text-sm text-muted-foreground">没有符合搜索条件的作业</div> : null}
        </div>}
      </section>
    </div>
  </Modal>
  <ConfirmModal
    open={open && confirmation !== null}
    title={confirmation === 'clear' ? '清空 StreamPark 来源' : '迁移 StreamPark 作业'}
    confirmLabel={confirmation === 'clear' ? '确认清空' : '确认迁移'}
    description={confirmation === 'clear'
      ? '确定清空当前工作空间的 StreamPark 数据库来源吗？'
      : `确定迁移选中的 ${selected.size} 个作业吗？同名作业将更新为 StreamPark 中的最新定义。`}
    tone={confirmation === 'clear' ? 'danger' : 'default'}
    loading={busy === 'clear' || busy === 'migrate'}
    onClose={() => setConfirmation(null)}
    onConfirm={confirmation === 'clear' ? clearSource : migrateSelected}
  />
  </>;
}
