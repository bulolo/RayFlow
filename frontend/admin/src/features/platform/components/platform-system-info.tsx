'use client';

import { useRef, type ReactNode } from 'react';
import { Activity, CheckCircle2, Copy, Database, Layers3, RefreshCw, Server, Trash2, Upload, Waypoints, XCircle, Zap } from 'lucide-react';
import { toast } from '@/lib/toast';
import { Button, SectionHeader, Tooltip } from '@/components/ui';
import { cn } from '@/lib/utils';
import {
  type SystemInfoConnectionStatus,
  type SystemInfoResourceTypeCount,
  useDeletePlatformLicense,
  useGetPlatformSystemInfo,
  useUploadPlatformLicense,
} from '@/shared/api';
import { getErrorMessage } from '@/lib/error-message';

function statusText(ok?: boolean) {
  return ok ? '连接正常' : '连接失败';
}

function editionLabel(edition?: string) {
  return edition === 'enterprise' ? '企业版' : '社区版';
}

function formatLicenseExpiresAt(value?: string) {
  if (!value) return '-';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return value;
  return date.toLocaleString();
}

const LICENSE_FEATURE_LABELS: Record<string, string> = {
  platform_branding: '品牌外观',
  advanced_scheduler: '高级任务调度',
  multi_tenant_admin: '多租户管理',
  open_api: '开放 API',
  plugin_job_difference_comparison: '作业差异对比插件',
};

function formatLicenseFeatures(features?: string[]): ReactNode {
  if (!features?.length) return '-';
  return <span className="flex max-w-full flex-wrap justify-end gap-1.5">
    {features.map((feature) => <span key={feature} className="rounded-full bg-emerald-50 px-2 py-0.5 text-[11px] font-bold text-emerald-700">
      {LICENSE_FEATURE_LABELS[feature] ?? feature}
    </span>)}
  </span>;
}

function formatNumber(value?: number) {
  return String(value ?? 0);
}

async function copyInstallationId(value?: string) {
  if (!value) return;
  await navigator.clipboard.writeText(value);
  toast.success('安装 ID 已复制');
}

function InfoRow({ label, mono, value }: { label: string; mono?: boolean; value?: ReactNode }) {
  return (
    <div className="flex items-center justify-between gap-4 border-t border-white/70 py-2 first:border-t-0">
      <span className="text-xs font-semibold text-slate-500">{label}</span>
      <Tooltip asChild content={typeof value === 'string' ? value : undefined}><span className={cn('min-w-0 text-right text-xs font-bold text-slate-800', typeof value === 'string' && 'truncate', mono && 'font-mono')}>
        {value || '-'}
      </span></Tooltip>
    </div>
  );
}

function Metric({ label, value, tone = 'default' }: { label: string; value?: number; tone?: 'default' | 'danger' | 'success' }) {
  return (
    <div className={cn(
      'rounded-lg border bg-white/70 px-3 py-2',
      tone === 'danger' ? 'border-rose-200 text-rose-700' : tone === 'success' ? 'border-emerald-200 text-emerald-700' : 'border-slate-200 text-slate-700',
    )}>
      <div className="text-[10px] font-bold uppercase tracking-wider text-slate-400">{label}</div>
      <div className="mt-1 text-lg font-black tabular-nums">{formatNumber(value)}</div>
    </div>
  );
}

function EngineCard({
  children,
  icon,
  iconBg,
  ping,
  title,
}: {
  children: ReactNode;
  icon: ReactNode;
  iconBg: string;
  ping?: boolean;
  title: string;
}) {
  return (
    <section className="rounded-xl border border-border-subtle bg-gradient-to-br from-white to-slate-50/80 p-4 shadow-sm">
      <div className="mb-3 flex items-center gap-2">
        <div className={cn('flex h-8 w-8 items-center justify-center rounded-lg', iconBg)}>
          {icon}
        </div>
        <h3 className="text-sm font-black text-slate-800">{title}</h3>
        {ping !== undefined ? (
          <span className={cn(
            'ml-auto inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-bold',
            ping ? 'bg-emerald-100 text-emerald-700' : 'bg-rose-100 text-rose-700',
          )}>
            {ping ? <CheckCircle2 className="h-3 w-3" /> : <XCircle className="h-3 w-3" />}
            {statusText(ping)}
          </span>
        ) : null}
      </div>
      <div className="space-y-0.5">{children}</div>
    </section>
  );
}

function ConnectionCard({
  connection,
  icon,
  iconBg,
  title,
}: {
  connection?: SystemInfoConnectionStatus;
  icon: ReactNode;
  iconBg: string;
  title: string;
}) {
  return (
    <EngineCard icon={icon} iconBg={iconBg} ping={connection?.ping} title={title}>
      <InfoRow label="后端" value={connection?.backend} />
      <InfoRow label="连接地址" value={connection?.connection || '-'} mono />
      <InfoRow label="状态说明" value={connection?.message || '-'} />
    </EngineCard>
  );
}

function ResourceBreakdown({ items }: { items?: SystemInfoResourceTypeCount[] }) {
  if (!items?.length) {
    return <p className="pt-2 text-xs font-medium text-slate-400">暂无资源类型统计</p>;
  }
  return (
    <div className="mt-3 flex flex-wrap gap-2">
      {items.map((item) => (
        <span key={item.type} className="rounded-full border border-slate-200 bg-white px-2.5 py-1 text-[11px] font-bold text-slate-600">
          {item.type}: {item.count ?? 0}
        </span>
      ))}
    </div>
  );
}

export function PlatformSystemInfo() {
  const fileInput = useRef<HTMLInputElement>(null);
  const systemInfo = useGetPlatformSystemInfo({ query: { staleTime: 30_000, retry: 1 } });
  const uploadLicense = useUploadPlatformLicense();
  const deleteLicense = useDeletePlatformLicense();
  const data = systemInfo.data;
  const refreshing = systemInfo.isFetching;
  const licenseBusy = uploadLicense.isPending || deleteLicense.isPending;

  async function handleLicenseFile(file?: File) {
    if (!file) return;
    if (file.size > 1024 * 1024) {
      toast.error('授权文件不能超过 1 MB');
      return;
    }
    try {
      await uploadLicense.mutateAsync({ data: { file } });
      await systemInfo.refetch();
      toast.success('授权文件已更新');
    } catch (error) {
      toast.error(getErrorMessage(error, '授权文件无效或校验失败'));
    } finally {
      if (fileInput.current) fileInput.current.value = '';
    }
  }

  async function handleClearLicense() {
    try {
      await deleteLicense.mutateAsync();
      await systemInfo.refetch();
      toast.success('已清除授权，平台已切换为社区版');
    } catch (error) {
      toast.error(getErrorMessage(error, '清除授权失败'));
    }
  }

  return (
    <div className="max-w-5xl space-y-6">
      <SectionHeader
        title="系统信息"
        description="查看平台服务版本、数据库、Redis、Flyway 迁移和核心资源运行状态。"
        action={
          <Button variant="secondary" onClick={() => void systemInfo.refetch()} disabled={refreshing} className="h-9 px-4 text-xs font-bold">
            <RefreshCw className={cn('h-4 w-4', refreshing && 'animate-spin')} />
            刷新
          </Button>
        }
      />

      {systemInfo.isLoading || !data ? (
        <div className="rounded-xl border border-border-subtle bg-white p-10 text-center text-sm font-semibold text-muted-foreground shadow-sm">
          系统信息加载中...
        </div>
      ) : (
        <div className="grid gap-4 md:grid-cols-2">
          <div className="md:col-span-2">
            <EngineCard icon={<Waypoints className="h-4 w-4 text-slate-600" />} iconBg="bg-slate-100" title="系统">
              <div className="grid gap-x-6 md:grid-cols-2">
                <InfoRow label="版本" value={`v${data.system?.version || '-'}`} />
                <InfoRow label="运行版本" value={editionLabel(data.system?.edition)} />
                <InfoRow label="授权状态" value={data.system?.licensed ? '已授权' : '未授权'} />
                {data.system?.licensed ? (
                  <>
                    <InfoRow label="授权客户" value={data.system.licenseCustomer || '-'} />
                    <InfoRow label="授权到期" value={formatLicenseExpiresAt(data.system.licenseExpiresAt)} />
                    <InfoRow label="授权功能" value={formatLicenseFeatures(data.system.licenseFeatures)} />
                  </>
                ) : null}
                <InfoRow label="运行环境" value={data.system?.environment || '-'} />
                <InfoRow
                  label="部署实例 ID"
                  value={
                    <span className="inline-flex max-w-full items-center gap-1.5">
                      <span className="truncate font-mono">{data.system?.installationId || '-'}</span>
                      {data.system?.installationId ? (
                        <Tooltip asChild content="复制部署实例 ID">
                          <button
                            type="button"
                            aria-label="复制部署实例 ID"
                            className="shrink-0 rounded p-0.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
                            onClick={() => void copyInstallationId(data.system?.installationId)}
                          >
                            <Copy className="h-3.5 w-3.5" />
                          </button>
                        </Tooltip>
                      ) : null}
                    </span>
                  }
                />
                <InfoRow label="时区" value={data.system?.timezone || '-'} />
                <InfoRow label="Java" value={data.system?.javaVersion || '-'} />
              </div>
              <div className="mt-3 flex flex-wrap items-center justify-between gap-3 border-t border-slate-100 pt-3">
                <div className="text-xs text-slate-500">
                  上传有效授权后启用企业功能；清除授权将自动回退社区版。
                </div>
                <div className="flex items-center gap-2">
                  <input
                    ref={fileInput}
                    type="file"
                    accept=".json,.license,.txt,application/json,text/plain"
                    className="hidden"
                    onChange={(event) => void handleLicenseFile(event.target.files?.[0])}
                  />
                  <Button
                    variant="secondary"
                    className="h-8 px-3 text-xs"
                    disabled={licenseBusy}
                    onClick={() => fileInput.current?.click()}
                  >
                    <Upload className="h-3.5 w-3.5" />
                    上传授权
                  </Button>
                  {data.system?.licensed ? (
                    <Button
                      variant="ghost"
                      className="h-8 px-3 text-xs text-rose-600 hover:text-rose-700"
                      disabled={licenseBusy}
                      onClick={() => void handleClearLicense()}
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                      清除授权
                    </Button>
                  ) : null}
                </div>
              </div>
            </EngineCard>
          </div>

          <ConnectionCard
            connection={data.database}
            icon={<Database className="h-4 w-4 text-emerald-700" />}
            iconBg="bg-emerald-100"
            title="数据库"
          />

          <ConnectionCard
            connection={data.cache}
            icon={<Zap className="h-4 w-4 text-amber-700" />}
            iconBg="bg-amber-100"
            title="缓存"
          />

          <EngineCard icon={<Layers3 className="h-4 w-4 text-blue-700" />} iconBg="bg-blue-100" ping={data.migration?.success} title="数据库迁移">
            <InfoRow label="迁移工具" value="Flyway" />
            <InfoRow label="是否启用" value={data.migration?.enabled ? '已启用' : '未启用'} />
            <InfoRow label="当前版本" value={data.migration?.currentVersion || '-'} />
            <InfoRow label="当前描述" value={data.migration?.currentDescription || '-'} />
          </EngineCard>

          <EngineCard icon={<Server className="h-4 w-4 text-cyan-700" />} iconBg="bg-cyan-100" ping={(data.runtimes?.unreachable ?? 0) === 0} title="Flink 运行时">
            <div className="grid grid-cols-3 gap-2">
              <Metric label="总数" value={data.runtimes?.total} />
              <Metric label="平台" value={data.runtimes?.platform} />
              <Metric label="工作空间运行时" value={data.runtimes?.tenant} />
              <Metric label="运行中" value={data.runtimes?.running} tone="success" />
              <Metric label="不可达" value={data.runtimes?.unreachable} tone={(data.runtimes?.unreachable ?? 0) > 0 ? 'danger' : 'default'} />
              <Metric label="Gateway" value={data.runtimes?.gatewayRunning} />
            </div>
            <InfoRow label="内置运行时" value={data.runtimes?.builtinFlinkVersion || '-'} />
          </EngineCard>

          <div className="md:col-span-2">
            <EngineCard icon={<Activity className="h-4 w-4 text-indigo-700" />} iconBg="bg-indigo-100" title="资源统计">
              <div className="grid gap-2 md:grid-cols-4">
                <Metric label="工作空间" value={data.resources?.tenants} />
                <Metric label="用户" value={data.resources?.users} />
                <Metric label="Flink 作业" value={data.resources?.flinkJobs} />
                <Metric label="调度工作流" value={data.resources?.schedulerWorkflows} />
                <Metric label="Paimon" value={data.resources?.paimonCatalogs} />
                <Metric label="StarRocks" value={data.resources?.starRocksConnections} />
                <Metric label="Fluss" value={data.resources?.flussClusters} />
              </div>
              <ResourceBreakdown items={data.resources?.lakeResources} />
            </EngineCard>
          </div>
        </div>
      )}
    </div>
  );
}
