'use client';

import { GitCompare, Loader2, Save, Unplug } from 'lucide-react';
import { useEffect, useState } from 'react';
import { toast } from '@/lib/toast';
import {
  deleteFlinkJobComparisonSource,
  getFlinkJobComparisonSource,
  saveFlinkJobComparisonSource,
  testFlinkJobComparisonSource,
  type FlinkJobComparisonSourceRequest,
  type FlinkJobComparisonSourceResponse,
} from '@/shared/api';
import { Button, ConfirmModal, Field, Modal } from '@/components/ui';
import { getErrorMessage } from '@/lib/error-message';

const EMPTY_SOURCE: FlinkJobComparisonSourceRequest = {
  sourceName: '生产环境',
  baseUrl: '',
  apiKey: '',
};

export function JobDifferenceComparisonConfigModal({
  open,
  onOpenChange,
  workspaceKey,
  migration = false,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  workspaceKey?: string | null;
  migration?: boolean;
}) {
  const [source, setSource] = useState<FlinkJobComparisonSourceRequest>(EMPTY_SOURCE);
  const [resolvedWorkspace, setResolvedWorkspace] = useState<Pick<FlinkJobComparisonSourceResponse, 'workspaceName' | 'workspaceSlug'> | null>(null);
  const [configured, setConfigured] = useState(false);
  const [busy, setBusy] = useState<'load' | 'save' | 'clear' | null>(null);
  const [clearConfirmationOpen, setClearConfirmationOpen] = useState(false);

  useEffect(() => {
    if (!open) return undefined;
    let active = true;
    const timer = window.setTimeout(async () => {
      setBusy('load');
      setSource(EMPTY_SOURCE);
      setResolvedWorkspace(null);
      setConfigured(false);
      setClearConfirmationOpen(false);
      try {
        const value = await getFlinkJobComparisonSource();
        if (!active) return;
        if (value) {
          setSource({
            sourceName: value.sourceName ?? '生产环境',
            baseUrl: value.baseUrl ?? '',
            apiKey: '',
          });
          setResolvedWorkspace({ workspaceName: value.workspaceName, workspaceSlug: value.workspaceSlug });
          setConfigured(true);
        }
      } catch (error) {
        if (active) toast.error(getErrorMessage(error, '读取差异对比来源失败'));
      } finally {
        if (active) setBusy(null);
      }
    }, 0);
    return () => {
      active = false;
      window.clearTimeout(timer);
    };
  }, [open, workspaceKey]);

  async function saveAndTest() {
    setBusy('save');
    let saved = false;
    try {
      const value = await saveFlinkJobComparisonSource(source);
      saved = true;
      setConfigured(true);
      setResolvedWorkspace({ workspaceName: value.workspaceName, workspaceSlug: value.workspaceSlug });
      setSource((current) => ({ ...current, apiKey: '' }));
      await testFlinkJobComparisonSource();
      toast.success(`来源配置已保存，已识别工作空间“${value.workspaceName || value.workspaceSlug || '-'}”`);
    } catch (error) {
      toast.error(getErrorMessage(error, saved ? '配置已保存，但连接测试失败' : '保存来源配置失败'));
    } finally {
      setBusy(null);
    }
  }

  async function clearSource() {
    setBusy('clear');
    try {
      await deleteFlinkJobComparisonSource();
      setSource(EMPTY_SOURCE);
      setResolvedWorkspace(null);
      setConfigured(false);
      setClearConfirmationOpen(false);
      toast.success('已清空差异对比来源配置');
    } catch (error) {
      toast.error(getErrorMessage(error, '清空来源配置失败'));
    } finally {
      setBusy(null);
    }
  }

  const savingDisabled = Boolean(busy)
    || !source.sourceName.trim()
    || !source.baseUrl.trim()
    || (!configured && !source.apiKey?.trim());

  return <>
    <Modal
      open={open}
      onOpenChange={(nextOpen) => {
        if (!nextOpen) setClearConfirmationOpen(false);
        onOpenChange(nextOpen);
      }}
      title={migration ? 'RayFlow 作业迁移配置' : '作业差异对比配置'}
      description={migration ? '维护当前工作空间的迁移来源 RayFlow 开放 API；此来源配置也用于作业差异对比。' : '维护当前工作空间的来源 RayFlow 开放 API，用于作业差异对比。'}
      size="wide"
      showSubmit={false}
      cancelLabel="关闭"
    >
      <section className="rounded-xl border border-border bg-slate-50 p-4">
        <div className="mb-4 flex items-start justify-between gap-3">
          <div>
            <h3 className="flex items-center gap-2 text-sm font-bold"><GitCompare className="h-4 w-4 text-primary" />来源开放 API</h3>
            <p className="mt-1 text-xs leading-5 text-muted-foreground">服务地址只填写协议和 Host/域名，不填写 API 路径；Docker 开发环境可使用 http://host.docker.internal:8080。</p>
          </div>
          {busy === 'load'
            ? <Loader2 className="h-4 w-4 animate-spin text-muted-foreground" />
            : <span className={`shrink-0 rounded-full px-2.5 py-1 text-xs font-bold ${configured ? 'bg-emerald-100 text-emerald-700' : 'bg-slate-200 text-slate-600'}`}>{configured ? '已配置' : '未配置'}</span>}
        </div>
        <div className="grid gap-3 md:grid-cols-2">
          <Field label="来源名称" required value={source.sourceName} placeholder="例如：生产" onChange={(event) => setSource({ ...source, sourceName: event.target.value })} />
          <Field label="来源服务地址" required value={source.baseUrl} placeholder="https://rayflow.example.com" onChange={(event) => setSource({ ...source, baseUrl: event.target.value })} />
          <Field
            label="工作空间"
            readOnly
            value={resolvedWorkspace ? `${resolvedWorkspace.workspaceName || '-'}（${resolvedWorkspace.workspaceSlug || '-'}）` : ''}
            placeholder="保存时根据访问密钥自动识别"
            hint="由来源服务根据访问密钥识别，不能手动修改。"
          />
          <Field label="访问密钥" required={!configured} type="password" autoComplete="new-password" value={source.apiKey ?? ''} placeholder={configured ? '留空表示不修改' : '请输入来源工作空间访问密钥'} onChange={(event) => setSource({ ...source, apiKey: event.target.value })} />
        </div>
        <div className="mt-4 flex flex-wrap justify-end gap-2">
          {configured ? <Button variant="ghost" className="text-rose-600" disabled={Boolean(busy)} onClick={() => setClearConfirmationOpen(true)}><Unplug className="h-4 w-4" />清空配置</Button> : null}
          <Button variant="primary" disabled={savingDisabled} onClick={() => void saveAndTest()}>{busy === 'save' ? <Loader2 className="h-4 w-4 animate-spin" /> : <Save className="h-4 w-4" />}保存并测试</Button>
        </div>
      </section>
    </Modal>
    <ConfirmModal
      open={open && clearConfirmationOpen}
      title={migration ? '清空迁移来源' : '清空差异对比来源'}
      confirmLabel="确认清空"
      description="确定清空当前工作空间的来源配置吗？迁移和差异对比共用此配置。"
      tone="danger"
      loading={busy === 'clear'}
      onClose={() => setClearConfirmationOpen(false)}
      onConfirm={clearSource}
    />
  </>;
}
