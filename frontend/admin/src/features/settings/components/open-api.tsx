'use client';
import { useEffect, useRef, useState } from 'react';
import { Copy, KeyRound, Power, Trash2 } from 'lucide-react';
import { toast } from '@/lib/toast';
import { Button, ConfirmModal, SectionCard, SectionHeader, SectionRow } from '@/components/ui';
import { LicenseFeatureNotice } from '@/components/license-feature-notice';
import {
  ApiError,
  createOpenApiKey,
  getOpenApiConfig,
  revokeOpenApiKey,
  setOpenApiEnabled,
  type OpenApiConfigResponse,
  type OpenApiKeyCreatedResponse,
} from '@/shared/api';
import { useWorkspacePermissions, hasWorkspacePermission } from '@/shared/auth/workspace-permissions';
import { copyText } from '@/lib/clipboard';
import { getErrorMessage } from '@/lib/error-message';
import { formatBackendUtcDateTime } from '@/lib/date';
import { useTenantStore } from '@/stores/tenant-store';

function OpenApiKeyValue({ apiKey, label }: { apiKey: string; label: string }) {
  const input = useRef<HTMLTextAreaElement>(null);
  async function copy() {
    if (await copyText(apiKey)) {
      toast.success('密钥已复制');
    } else {
      input.current?.focus();
      input.current?.select();
      toast.error('自动复制失败，已选中密钥，请按 Ctrl+C 或 ⌘C 复制');
    }
  }
  return <div className="grid w-full max-w-xl gap-2">
    <textarea ref={input} aria-label={label} readOnly rows={2}
      className="w-full resize-none break-all rounded-lg border border-border bg-slate-50 px-3 py-2 font-mono text-xs leading-5"
      value={apiKey} onFocus={(event) => event.currentTarget.select()} />
    <div className="flex justify-end"><Button variant="secondary" onClick={() => void copy()}><Copy className="h-4 w-4" />复制完整密钥</Button></div>
  </div>;
}

export function OpenApiSettings() {
  const [config, setConfig] = useState<OpenApiConfigResponse | null>(null);
  const [keyName, setKeyName] = useState('');
  const [createdKey, setCreatedKey] = useState<(OpenApiKeyCreatedResponse & { workspaceSlug?: string | null }) | null>(null);
  const [pendingRevoke, setPendingRevoke] = useState<{ id: number; name: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [licenseError, setLicenseError] = useState(false);
  const workspacePermissions = useWorkspacePermissions();
  const canManage = hasWorkspacePermission(workspacePermissions.data, 'open-api:manage');
  const selectedTenantSlug = useTenantStore((state) => state.selectedTenantSlug);
  useEffect(() => {
    let active = true;
    void getOpenApiConfig().then((nextConfig) => {
      if (!active) return;
      setConfig(nextConfig);
      setLicenseError(false);
      setCreatedKey(null);
      setKeyName('');
      setPendingRevoke(null);
    }).catch((error) => {
      if (!active) return;
      const restricted = error instanceof ApiError && error.status === 403 && error.message.includes('open_api');
      setLicenseError(restricted);
      if (active && !restricted) toast.error(getErrorMessage(error, '读取开放接口配置失败'));
    });
    return () => {
      active = false;
    };
  }, [selectedTenantSlug]);
  const currentConfig = config?.workspaceSlug === selectedTenantSlug ? config : null;
  async function toggle() {
    setBusy(true); try { setConfig(await setOpenApiEnabled({ enabled: !currentConfig?.enabled })); } catch (error) { toast.error(getErrorMessage(error, '更新开放接口失败')); } finally { setBusy(false); }
  }
  async function createKey() {
    const normalizedName = keyName.trim();
    if (!normalizedName) {
      toast.error('请输入密钥名称');
      return;
    }
    setBusy(true);
    try {
      const created = await createOpenApiKey({ keyName: normalizedName });
      setCreatedKey({ ...created, workspaceSlug: selectedTenantSlug });
      setKeyName('');
      toast.success('新密钥已生成，可在访问密钥列表中查看和复制');
      try {
        setConfig(await getOpenApiConfig());
      } catch (error) {
        toast.warning(getErrorMessage(error, '密钥已生成，但刷新列表失败，请先复制保存密钥'));
      }
    } catch (error) {
      toast.error(getErrorMessage(error, '生成密钥失败'));
    } finally {
      setBusy(false);
    }
  }
  async function revokeKey(id: number) {
    setBusy(true);
    try {
      await revokeOpenApiKey(id);
      if (createdKey?.id === id) setCreatedKey(null);
      setConfig(await getOpenApiConfig());
      setPendingRevoke(null);
      toast.success('密钥已吊销');
    } catch (error) {
      toast.error(getErrorMessage(error, '吊销密钥失败'));
    } finally {
      setBusy(false);
    }
  }
  const endpoints = currentConfig ? [{
    method: 'GET',
    path: '/api/open/v1/jobs',
    name: 'Flink 作业定义',
    description: '读取当前工作空间的 Flink SQL、Flink JAR、Shell 和 DB SQL 作业定义及 ID。使用 jobType 筛选 DB SQL 时填写 DB_SQL。',
  }, {
    method: 'POST',
    path: '/api/open/v1/jobs/{jobId}:start',
    name: '启动 Flink 作业',
    description: '按作业 ID 启动最新已发布版本。',
  }, {
    method: 'POST',
    path: '/api/open/v1/jobs/{jobId}:cancel',
    name: '取消 Flink 作业',
    description: '按作业 ID 取消当前运行实例。',
  }, {
    method: 'GET',
    path: '/api/open/v1/jobs/{jobId}:status',
    name: '查询 Flink 作业状态',
    description: '按作业 ID 查询当前作业状态及运行实例信息。',
  }, {
    method: 'POST',
    path: '/api/open/v1/scheduler/workflows/{workflowId}:start',
    name: '启动调度任务',
    description: '按工作流 ID 启动已发布的调度任务，并返回运行实例 ID。',
  }, {
    method: 'POST',
    path: '/api/open/v1/scheduler/executions/{executionId}:cancel',
    name: '取消调度任务',
    description: '按运行实例 ID 取消调度任务。',
  }, {
    method: 'GET',
    path: '/api/open/v1/scheduler/executions/{executionId}:status',
    name: '查询调度任务状态',
    description: '按运行实例 ID 查询调度任务当前状态。',
  }] : [];
  if (licenseError) return <div className="w-full space-y-6"><SectionHeader title="开放 API" description="为第三方系统提供受控接口，并独立管理访问密钥。" /><LicenseFeatureNotice feature="开放 API" description="上传有效授权后才能配置和使用开放 API。" /></div>;
  return <div className="w-full space-y-6">
    <SectionHeader title="开放 API" description="为第三方系统提供受控接口，并独立管理访问密钥。" />
    <SectionCard title="访问控制">
      <SectionRow label="作用工作空间" description="开放状态、访问密钥和接口路径均按工作空间隔离。">
        <div className="flex items-center justify-end gap-2">
          <span className="text-sm font-semibold text-foreground">{currentConfig?.workspaceName || '正在读取…'}</span>
          {currentConfig?.workspaceSlug ? <code className="rounded-md bg-slate-100 px-2 py-1 text-xs font-semibold text-slate-600">{currentConfig.workspaceSlug}</code> : null}
        </div>
      </SectionRow>
      <SectionRow label="启用开放 API" description="默认关闭；关闭后已有密钥立即失效。">
        <Button variant={currentConfig?.enabled ? 'secondary' : 'primary'} className={currentConfig?.enabled ? 'text-rose-600' : undefined} disabled={busy || !currentConfig || !canManage} onClick={() => void toggle()}><Power className="h-4 w-4" />{currentConfig?.enabled ? '关闭' : '开启'}</Button>
      </SectionRow>
      <SectionRow label="新增访问密钥" description="为不同系统分别创建密钥，最多 20 把；密钥创建后可单独吊销。">
        <div className="grid w-full max-w-xl gap-4">
          <label className="grid gap-1.5 text-left">
            <span className="text-xs font-semibold text-slate-600">密钥名称</span>
            <input
              value={keyName}
              onChange={(event) => setKeyName(event.target.value)}
              onKeyDown={(event) => { if (event.key === 'Enter') void createKey(); }}
              maxLength={64}
              placeholder="例如：生产差异对比"
              disabled={busy || !currentConfig?.enabled || !canManage}
              className="h-9 rounded-lg border border-border bg-white px-3 text-sm outline-none focus:border-primary disabled:bg-slate-50"
            />
          </label>
          <div className="flex justify-end">
            <Button disabled={busy || !canManage || !currentConfig?.enabled || !keyName.trim() || (currentConfig.keys?.length ?? 0) >= 20} onClick={() => void createKey()}><KeyRound className="h-4 w-4" />生成访问密钥</Button>
          </div>
        </div>
      </SectionRow>
      {currentConfig && canManage && createdKey?.apiKey && createdKey.workspaceSlug === selectedTenantSlug && !currentConfig.keys?.some((key) => key.id === createdKey.id && key.apiKey) ? <div className="px-5 py-4">
        <p className="text-sm font-bold text-foreground">新密钥：{createdKey.keyName ?? ''}</p>
        <p className="mt-1 text-xs leading-5 text-muted-foreground">密钥已生成，可复制后使用；刷新列表成功后会显示在下方。</p>
        <div className="mt-3"><OpenApiKeyValue apiKey={createdKey.apiKey} label="新建访问密钥" /></div>
      </div> : null}
    </SectionCard>
    <SectionCard title={`访问密钥（${currentConfig?.keys?.length ?? 0}）`}>
      <p className="px-5 py-3 text-xs leading-5 text-muted-foreground">新建密钥可在此查看完整值并复制；旧版仅保存摘要的密钥无法还原，需要重新创建。</p>
      {currentConfig?.keys?.map((key) => <div key={key.id} className="flex items-start justify-between gap-4 border-b border-border px-5 py-4 last:border-b-0">
        <div className="min-w-0 flex-1">
          <div className="truncate text-sm font-bold text-foreground">{key.keyName}</div>
          {canManage && key.apiKey ? <div className="mt-2"><OpenApiKeyValue apiKey={key.apiKey} label={`访问密钥：${key.keyName ?? ''}`} /></div> : <p className="mt-1 text-xs text-muted-foreground">{canManage ? '此密钥未保存可恢复的完整值，请重新创建。' : '仅管理人员可查看完整密钥。'}</p>}
          <div className="mt-1 flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted-foreground">
            {!canManage || !key.apiKey ? <code>{key.keyPrefix}…</code> : null}
            <span>创建于 {formatBackendUtcDateTime(key.createdAt)}</span>
          </div>
        </div>
        <Button variant="ghost" className="shrink-0 text-rose-600" disabled={busy || !canManage || key.id == null} onClick={() => key.id != null && setPendingRevoke({ id: key.id, name: key.keyName || String(key.id) })}><Trash2 className="h-4 w-4" />吊销</Button>
      </div>)}
      {currentConfig && !currentConfig.keys?.length ? <div className="px-5 py-6 text-sm text-muted-foreground">尚未创建访问密钥。</div> : null}
    </SectionCard>
    <SectionCard title={`开放接口（${endpoints.length}）`}>
      {endpoints.map((endpoint) => <div key={`${endpoint.method}:${endpoint.path}`} className="grid gap-2 px-5 py-4">
        <div className="flex items-center gap-2">
          <span className={`rounded-md px-2 py-1 font-mono text-xs font-bold ${endpoint.method === 'GET' ? 'bg-emerald-50 text-emerald-700' : 'bg-blue-50 text-blue-700'}`}>{endpoint.method}</span>
          <span className="text-sm font-bold text-foreground">{endpoint.name}</span>
        </div>
        <code className="select-all break-all rounded-lg border border-border bg-slate-50 px-3 py-2 text-xs leading-5 text-slate-700">{endpoint.path}</code>
        <p className="text-xs leading-5 text-muted-foreground">{endpoint.description}</p>
      </div>)}
      {!endpoints.length ? <div className="px-5 py-6 text-sm text-muted-foreground">正在读取当前工作空间的接口信息…</div> : null}
    </SectionCard>
    <ConfirmModal
      open={Boolean(pendingRevoke && config?.workspaceSlug === selectedTenantSlug)}
      title="吊销访问密钥"
      confirmLabel="确认吊销"
      description={`确定吊销密钥“${pendingRevoke?.name ?? ''}”吗？使用该密钥的系统将立即无法访问。`}
      tone="danger"
      loading={busy}
      onClose={() => setPendingRevoke(null)}
      onConfirm={() => pendingRevoke ? revokeKey(pendingRevoke.id) : Promise.resolve()}
    />
  </div>;
}
