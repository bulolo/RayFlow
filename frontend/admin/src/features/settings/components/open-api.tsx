'use client';
import { useEffect, useState } from 'react';
import { Copy, KeyRound, Power } from 'lucide-react';
import { toast } from 'sonner';
import { Button, SectionCard, SectionHeader, SectionRow } from '@/components/ui';
import { getOpenApiConfig, rotateOpenApiKey, setOpenApiEnabled, type OpenApiConfigResponse } from '@/shared/api';
import { getErrorMessage } from '@/lib/error-message';
import { useTenantStore } from '@/stores/tenant-store';

export function OpenApiSettings() {
  const [config, setConfig] = useState<OpenApiConfigResponse | null>(null);
  const [busy, setBusy] = useState(false);
  const selectedTenantSlug = useTenantStore((state) => state.selectedTenantSlug);
  useEffect(() => {
    void getOpenApiConfig().then(setConfig).catch((error) => toast.error(getErrorMessage(error, '读取开放接口配置失败')));
  }, [selectedTenantSlug]);
  const currentConfig = config?.workspaceSlug === selectedTenantSlug ? config : null;
  async function toggle() {
    setBusy(true); try { setConfig(await setOpenApiEnabled({ enabled: !currentConfig?.enabled })); } catch (error) { toast.error(getErrorMessage(error, '更新开放接口失败')); } finally { setBusy(false); }
  }
  async function rotate() {
    setBusy(true); try { setConfig(await rotateOpenApiKey()); toast.success('新密钥已生成，请立即保存'); } catch (error) { toast.error(getErrorMessage(error, '生成密钥失败')); } finally { setBusy(false); }
  }
  const endpoints = currentConfig?.workspaceSlug ? [{
    method: 'GET',
    path: `/api/open/v1/workspaces/${currentConfig.workspaceSlug}/flink/jobs`,
    description: '读取当前工作空间的 SQL 和 JAR 作业定义；可使用 jobType 查询参数筛选类型。',
  }] : [];
  return <div className="w-full space-y-6">
    <SectionHeader title="开放 API" description={`允许外部系统以只读密钥读取当前工作空间的作业定义${currentConfig?.workspaceName && currentConfig.workspaceSlug ? `；当前为“${currentConfig.workspaceName}”（${currentConfig.workspaceSlug}）` : ''}。`} />
    <SectionCard title="访问控制">
      <SectionRow label="启用开放 API" description="默认关闭；关闭后已有密钥立即失效。">
        <Button variant={currentConfig?.enabled ? 'secondary' : 'primary'} className={currentConfig?.enabled ? 'text-rose-600' : undefined} disabled={busy || !currentConfig} onClick={() => void toggle()}><Power className="h-4 w-4" />{currentConfig?.enabled ? '关闭' : '开启'}</Button>
      </SectionRow>
      <SectionRow label="只读访问密钥" description={currentConfig?.keyPrefix ? `当前密钥：${currentConfig.keyPrefix}…` : '尚未生成密钥'}>
        <Button disabled={busy || !currentConfig?.enabled} onClick={() => void rotate()}><KeyRound className="h-4 w-4" />{currentConfig?.keyPrefix ? '轮换密钥' : '生成密钥'}</Button>
      </SectionRow>
      {currentConfig?.apiKey ? <SectionRow label="新密钥（仅显示一次）" description="关闭或刷新页面后无法再次查看。">
        <div className="flex max-w-xl gap-2"><input readOnly className="h-9 min-w-0 flex-1 rounded-lg border border-border bg-slate-50 px-3 font-mono text-xs" value={currentConfig.apiKey} /><Button variant="ghost" onClick={() => void navigator.clipboard.writeText(currentConfig.apiKey ?? '')}><Copy className="h-4 w-4" />复制</Button></div>
      </SectionRow> : null}
    </SectionCard>
    <SectionCard title={`开放接口（${endpoints.length}）`}>
      {endpoints.map((endpoint) => <div key={`${endpoint.method}:${endpoint.path}`} className="grid gap-2 px-5 py-4">
        <div className="flex items-center gap-2">
          <span className="rounded-md bg-emerald-50 px-2 py-1 font-mono text-xs font-bold text-emerald-700">{endpoint.method}</span>
          <span className="text-sm font-bold text-foreground">Flink 作业定义</span>
        </div>
        <code className="select-all break-all rounded-lg border border-border bg-slate-50 px-3 py-2 text-xs leading-5 text-slate-700">{endpoint.path}</code>
        <p className="text-xs leading-5 text-muted-foreground">{endpoint.description}</p>
      </div>)}
      {!endpoints.length ? <div className="px-5 py-6 text-sm text-muted-foreground">正在读取当前工作空间的接口信息…</div> : null}
    </SectionCard>
  </div>;
}
