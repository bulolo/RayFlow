'use client';
import { useEffect, useState } from 'react';
import { Copy, KeyRound, Power, Trash2 } from 'lucide-react';
import { toast } from 'sonner';
import { Button, ConfirmModal, SectionCard, SectionHeader, SectionRow } from '@/components/ui';
import {
  createOpenApiKey,
  getOpenApiConfig,
  revokeOpenApiKey,
  setOpenApiEnabled,
  type OpenApiConfigResponse,
  type OpenApiKeyCreatedResponse,
} from '@/shared/api';
import { getErrorMessage } from '@/lib/error-message';
import { useTenantStore } from '@/stores/tenant-store';

export function OpenApiSettings() {
  const [config, setConfig] = useState<OpenApiConfigResponse | null>(null);
  const [keyName, setKeyName] = useState('');
  const [allowJobOperations, setAllowJobOperations] = useState(false);
  const [createdKey, setCreatedKey] = useState<OpenApiKeyCreatedResponse | null>(null);
  const [pendingRevoke, setPendingRevoke] = useState<{ id: number; name: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const selectedTenantSlug = useTenantStore((state) => state.selectedTenantSlug);
  useEffect(() => {
    let active = true;
    void getOpenApiConfig().then((nextConfig) => {
      if (!active) return;
      setConfig(nextConfig);
      setCreatedKey(null);
      setKeyName('');
      setAllowJobOperations(false);
      setPendingRevoke(null);
    }).catch((error) => {
      if (active) toast.error(getErrorMessage(error, '读取开放接口配置失败'));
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
      const created = await createOpenApiKey({ keyName: normalizedName, allowJobOperations });
      setCreatedKey(created);
      setKeyName('');
      setAllowJobOperations(false);
      setConfig(await getOpenApiConfig());
      toast.success('新密钥已生成，请立即保存');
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
    path: '/api/open/v1/workspace',
    name: '密钥所属工作空间',
    requiresOperations: false,
    description: '读取访问密钥绑定的工作空间名称和标识。',
  }, {
    method: 'GET',
    path: '/api/open/v1/flink/jobs',
    name: 'Flink 作业定义',
    requiresOperations: false,
    description: '读取当前工作空间的 SQL 和 JAR 作业定义及作业 ID；可使用 jobType 查询参数筛选类型。',
  }, {
    method: 'POST',
    path: '/api/open/v1/flink/jobs/{jobId}:start',
    name: '启动 Flink 作业',
    requiresOperations: true,
    description: '按作业 ID 启动最新已发布版本。',
  }, {
    method: 'POST',
    path: '/api/open/v1/flink/jobs/{jobId}:cancel',
    name: '取消 Flink 作业',
    requiresOperations: true,
    description: '按作业 ID 取消当前运行实例。',
  }] : [];
  const readonlyEndpointCount = endpoints.filter((endpoint) => !endpoint.requiresOperations).length;
  const allEndpointCount = endpoints.length;
  const readonlyEndpointNames = endpoints.filter((endpoint) => !endpoint.requiresOperations).map((endpoint) => endpoint.name).join('、');
  const allEndpointNames = endpoints.map((endpoint) => endpoint.name).join('、');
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
        <Button variant={currentConfig?.enabled ? 'secondary' : 'primary'} className={currentConfig?.enabled ? 'text-rose-600' : undefined} disabled={busy || !currentConfig} onClick={() => void toggle()}><Power className="h-4 w-4" />{currentConfig?.enabled ? '关闭' : '开启'}</Button>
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
              disabled={busy || !currentConfig?.enabled}
              className="h-9 rounded-lg border border-border bg-white px-3 text-sm outline-none focus:border-primary disabled:bg-slate-50"
            />
          </label>
          <div className="grid gap-1.5 text-left">
            <span className="text-xs font-semibold text-slate-600">权限范围</span>
            <div className="grid gap-2 sm:grid-cols-2" role="radiogroup" aria-label="访问密钥权限范围">
              <button
                type="button"
                role="radio"
                aria-checked={!allowJobOperations}
                disabled={busy || !currentConfig?.enabled}
                className={`rounded-lg border px-3 py-2.5 text-left transition-colors disabled:cursor-not-allowed disabled:opacity-50 ${!allowJobOperations ? 'border-primary bg-primary/5 ring-1 ring-primary' : 'border-border bg-white hover:border-slate-300'}`}
                onClick={() => setAllowJobOperations(false)}
              >
                <span className="block text-sm font-bold text-foreground">只读接口 <span className="font-medium text-muted-foreground">· {readonlyEndpointCount} 个</span></span>
                <span className="mt-1 block text-xs leading-5 text-muted-foreground">可用：{readonlyEndpointNames}</span>
              </button>
              <button
                type="button"
                role="radio"
                aria-checked={allowJobOperations}
                disabled={busy || !currentConfig?.enabled}
                className={`rounded-lg border px-3 py-2.5 text-left transition-colors disabled:cursor-not-allowed disabled:opacity-50 ${allowJobOperations ? 'border-primary bg-primary/5 ring-1 ring-primary' : 'border-border bg-white hover:border-slate-300'}`}
                onClick={() => setAllowJobOperations(true)}
              >
                <span className="block text-sm font-bold text-foreground">全部接口 <span className="font-medium text-muted-foreground">· {allEndpointCount} 个</span></span>
                <span className="mt-1 block text-xs leading-5 text-muted-foreground">可用：{allEndpointNames}</span>
              </button>
            </div>
          </div>
          <div className="flex justify-end">
            <Button disabled={busy || !currentConfig?.enabled || !keyName.trim() || (currentConfig.keys?.length ?? 0) >= 20} onClick={() => void createKey()}><KeyRound className="h-4 w-4" />生成{allowJobOperations ? '全部接口' : '只读'}密钥</Button>
          </div>
        </div>
      </SectionRow>
      {currentConfig && createdKey?.apiKey ? <SectionRow label={`新密钥：${createdKey.keyName ?? ''}`} description={`权限：${createdKey.allowJobOperations ? `全部接口，可用：${allEndpointNames}` : `只读接口，可用：${readonlyEndpointNames}`}。明文仅显示一次。`}>
        <div className="flex max-w-xl gap-2"><input readOnly className="h-9 min-w-0 flex-1 rounded-lg border border-border bg-slate-50 px-3 font-mono text-xs" value={createdKey.apiKey} /><Button variant="ghost" onClick={() => void navigator.clipboard.writeText(createdKey.apiKey ?? '')}><Copy className="h-4 w-4" />复制</Button></div>
      </SectionRow> : null}
    </SectionCard>
    <SectionCard title={`访问密钥（${currentConfig?.keys?.length ?? 0}）`}>
      {currentConfig?.keys?.map((key) => <div key={key.id} className="flex items-center justify-between gap-4 border-b border-border px-5 py-4 last:border-b-0">
        <div className="min-w-0">
          <div className="truncate text-sm font-bold text-foreground">{key.keyName}</div>
          <div className="mt-1 flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted-foreground">
            <code>{key.keyPrefix}…</code>
            <span>{key.allowJobOperations ? `全部接口 · ${allEndpointCount} 个` : `只读接口 · ${readonlyEndpointCount} 个`}</span>
            <span>创建于 {key.createdAt ? new Date(key.createdAt).toLocaleString() : '-'}</span>
          </div>
        </div>
        <Button variant="ghost" className="shrink-0 text-rose-600" disabled={busy || key.id == null} onClick={() => key.id != null && setPendingRevoke({ id: key.id, name: key.keyName || String(key.id) })}><Trash2 className="h-4 w-4" />吊销</Button>
      </div>)}
      {currentConfig && !currentConfig.keys?.length ? <div className="px-5 py-6 text-sm text-muted-foreground">尚未创建访问密钥。</div> : null}
    </SectionCard>
    <SectionCard title={`开放接口（${endpoints.length}）`}>
      {endpoints.map((endpoint) => <div key={`${endpoint.method}:${endpoint.path}`} className="grid gap-2 px-5 py-4">
        <div className="flex items-center gap-2">
          <span className={`rounded-md px-2 py-1 font-mono text-xs font-bold ${endpoint.method === 'GET' ? 'bg-emerald-50 text-emerald-700' : 'bg-blue-50 text-blue-700'}`}>{endpoint.method}</span>
          <span className="text-sm font-bold text-foreground">{endpoint.name}</span>
          <span className="rounded-full bg-slate-100 px-2 py-0.5 text-[11px] font-semibold text-slate-600">{endpoint.requiresOperations ? '需要全部接口权限' : '所有密钥可用'}</span>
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
