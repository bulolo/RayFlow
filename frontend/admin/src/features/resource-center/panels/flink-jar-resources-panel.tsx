'use client';

import { useMemo, useState } from 'react';
import { Package, Pencil, Trash2, Upload } from 'lucide-react';
import {
  type FlinkJarResourceRequest,
  type FlinkJarResourceResponse,
  useDeleteFlinkJarResource,
  useListFlinkJarResources,
  useUpdateFlinkJarResource,
  useUploadFlinkJarResource,
} from '@/shared/api';
import { Badge, Button, ConfirmModal, Field, Modal, SelectField } from '@/components/ui';
import { TablePagination, TableToolbar } from '@/components/data-display/table-shell';
import { ColumnFilterHeader, type ColumnFilterOption } from '@/components/data-display/table-column-controls';
import { ConnectionStatusBadge } from '@/features/resource-center/components/connection-status-badge';
import { ResourceActionButton } from '@/features/resource-center/components/resource-action-button';
import { ResourcePanelSkeleton } from '@/features/resource-center/components/resource-panel-skeleton';
import {
  emptyFlinkJarForm,
  flinkJarResourceStatusLabel,
  inferJarResourceName,
  inferJarResourceVersion,
  normalizeFlinkJarForm,
} from '@/features/resource-center/lib/resource-center-forms';
import { FLINK_JAR_USAGE_OPTIONS } from '@/shared/domain/flink-jar-usage';
import { getErrorMessage } from '@/lib/error-message';
import { cn } from '@/lib/utils';
import { toast } from 'sonner';

function displayPlatformJarName(storageUri?: string, fallback?: string) {
  const filename = storageUri?.split('/').pop();
  return filename ? decodeURIComponent(filename) : fallback;
}

const scopeFilterOptions: Array<ColumnFilterOption> = [
  { key: 'all', label: '全部' },
  { key: 'PLATFORM', label: '系统' },
  { key: 'TENANT', label: '工作空间' },
];

const statusFilterOptions: Array<ColumnFilterOption> = [
  { key: 'all', label: '全部' },
  { key: 'ACTIVE', label: '可用' },
  { key: 'INACTIVE', label: '已停用' },
];

export function FlinkJarResourcesPanel() {
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(10);
  const [keyword, setKeyword] = useState('');
  const [resourceScope, setResourceScope] = useState('');
  const [compatibleFlinkVersion, setCompatibleFlinkVersion] = useState('');
  const [resourceStatus, setResourceStatus] = useState('');
  const resources = useListFlinkJarResources(
    {
      isPager: 1,
      keyword: keyword.trim() || undefined,
      resourceScope: resourceScope || undefined,
      compatibleFlinkVersion: compatibleFlinkVersion || undefined,
      status: resourceStatus || undefined,
      page,
      size: pageSize,
    },
  );
  const updateResource = useUpdateFlinkJarResource();
  const deleteResource = useDeleteFlinkJarResource();
  const uploadResource = useUploadFlinkJarResource();
  const rows = useMemo(() => resources.data?.list ?? [], [resources.data?.list]);
  const flinkVersionFilterOptions = useMemo<Array<ColumnFilterOption>>(() => {
    const versions = new Set(['2.2.x', '2.3.x', '2.x']);
    for (const row of rows) {
      const version = row.compatibleFlinkVersion?.trim();
      if (!version) continue;
      const line = version.match(/^([0-9]+\.[0-9]+)(?:\.(?:[0-9]+|x))?$/);
      versions.add(line ? `${line[1]}.x` : version);
    }
    if (compatibleFlinkVersion) versions.add(compatibleFlinkVersion);
    return [{ key: 'all', label: '全部' }, ...Array.from(versions).map((version) => ({ key: version, label: `Flink ${version}` }))];
  }, [rows, compatibleFlinkVersion]);
  const [selectedId, setSelectedId] = useState<number | null>(null);
  const [uploadOpen, setUploadOpen] = useState(false);
  const [uploadFile, setUploadFile] = useState<File | null>(null);
  const [uploading, setUploading] = useState(false);
  const [editingResource, setEditingResource] = useState<FlinkJarResourceResponse | null>(null);
  const [pendingDeleteResource, setPendingDeleteResource] = useState<FlinkJarResourceResponse | null>(null);
  const [form, setForm] = useState<FlinkJarResourceRequest>(emptyFlinkJarForm);
  const total = resources.data?.pagination?.total ?? rows.length;
  const pageCount = Math.max(1, resources.data?.pagination?.pages ?? Math.ceil(total / pageSize));
  const selectedResource = rows.find((row) => row.id === selectedId) ?? rows[0];
  const saving = uploading || uploadResource.isPending || updateResource.isPending || deleteResource.isPending;
  const initialLoading = !resources.data && (resources.isLoading || resources.isFetching);
  const hasFilters = Boolean(keyword.trim() || resourceScope || compatibleFlinkVersion || resourceStatus);

  function updateFilter(setter: (value: string) => void, value: string) {
    setter(value);
    setSelectedId(null);
    setPage(1);
  }

  function clearFilters() {
    setKeyword('');
    setResourceScope('');
    setCompatibleFlinkVersion('');
    setResourceStatus('');
    setSelectedId(null);
    setPage(1);
  }

  function resetForm() {
    setForm(emptyFlinkJarForm);
  }

  function openUpload() {
    resetForm();
    setUploadFile(null);
    setUploadOpen(true);
  }

  function handleUploadFileChange(file: File | null) {
    setUploadFile(file);
    if (!file) return;
    setForm((current) => ({
      ...current,
      resourceName: current.resourceName || inferJarResourceName(file.name),
      resourceVersion: !current.resourceVersion || current.resourceVersion === '1.0.0'
        ? inferJarResourceVersion(file.name)
        : current.resourceVersion,
    }));
  }

  function openEdit(resource: FlinkJarResourceResponse) {
    if (resource.resourceScope === 'PLATFORM') return;
    setForm({
      checksum: resource.checksum ?? '',
      compatibleFlinkVersion: resource.compatibleFlinkVersion ?? '2.x',
      resourceName: resource.resourceName ?? '',
      resourceVersion: resource.resourceVersion ?? '1.0.0',
      status: resource.status ?? 'ACTIVE',
      purpose: resource.purpose ?? '',
      storageUri: resource.storageUri ?? '',
      loadTarget: resource.loadTarget ?? 'USER_LIB',
      pluginDirectory: resource.pluginDirectory ?? '',
    });
    setEditingResource(resource);
  }

  async function handleUpload() {
    if (!uploadFile) {
      toast.error('请选择 JAR 文件');
      return;
    }
    try {
      setUploading(true);
      const payload = normalizeFlinkJarForm({ ...form, storageUri: 's3://upload-placeholder' });
      const uploaded = await uploadResource.mutateAsync({
        data: { file: uploadFile },
        params: {
          compatibleFlinkVersion: payload.compatibleFlinkVersion ?? '2.x',
          resourceName: payload.resourceName || inferJarResourceName(uploadFile.name),
          resourceVersion: payload.resourceVersion || inferJarResourceVersion(uploadFile.name),
          status: payload.status ?? 'ACTIVE',
          purpose: payload.purpose,
          loadTarget: payload.loadTarget ?? 'USER_LIB',
          pluginDirectory: payload.pluginDirectory,
        },
      });
      toast.success(`Flink JAR「${uploaded.resourceName ?? payload.resourceName}」已上传`);
      setUploadOpen(false);
      setUploadFile(null);
      resetForm();
      await resources.refetch();
      setSelectedId(uploaded.id ?? null);
    } catch (error) {
      toast.error(getErrorMessage(error, '上传 Flink JAR 资源失败'));
    } finally {
      setUploading(false);
    }
  }

  async function handleUpdate() {
    if (!editingResource?.id) return;
    try {
      await updateResource.mutateAsync({ id: editingResource.id, data: normalizeFlinkJarForm(form) });
      toast.success(`Flink JAR「${form.resourceName}」已更新`);
      setEditingResource(null);
      resetForm();
      await resources.refetch();
    } catch (error) {
      toast.error(getErrorMessage(error, '更新 Flink JAR 资源失败'));
    }
  }

  async function handleDelete() {
    if (!pendingDeleteResource?.id || pendingDeleteResource.resourceScope === 'PLATFORM') return;
    try {
      await deleteResource.mutateAsync({ id: pendingDeleteResource.id });
      toast.success(`Flink JAR「${pendingDeleteResource.resourceName}」已删除`);
      setPendingDeleteResource(null);
      if (selectedId === pendingDeleteResource.id) {
        setSelectedId(null);
      }
      await resources.refetch();
    } catch (error) {
      toast.error(getErrorMessage(error, '删除 Flink JAR 资源失败'));
    }
  }

  return (
    initialLoading ? <ResourcePanelSkeleton /> :
    <div className="grid gap-5">
      <div className="min-w-0 border border-border-subtle bg-white">
        <div className="flex flex-col gap-3 border-b border-border-subtle bg-gradient-to-br from-slate-50 to-white px-5 py-5 md:flex-row md:items-start md:justify-between">
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <Package className="h-5 w-5 text-primary" />
              <h3 className="text-lg font-bold text-foreground">Flink JAR</h3>
            </div>
            <p className="mt-1 max-w-3xl text-sm font-medium leading-6 text-muted-foreground">
              管理作业主包、连接器、驱动和运行时依赖；用途说明帮助选择正确的 JAR。
            </p>
          </div>
          <div className="flex shrink-0 flex-wrap items-center gap-2">
            <Button size="sm" variant="primary" onClick={openUpload}>
              <Upload className="h-3.5 w-3.5" />
              上传 JAR
            </Button>
          </div>
        </div>
        <div className="border-b border-border-subtle p-4">
          <TableToolbar
            onSearchChange={(value) => updateFilter(setKeyword, value)}
            searchPlaceholder="搜索名称、版本或用途"
            searchValue={keyword}
            action={(
              <>
                {hasFilters ? <Button size="sm" variant="ghost" onClick={clearFilters}>清除筛选</Button> : null}
              </>
            )}
          />
        </div>
        <div className="overflow-hidden">
          <div className="w-full">
            <div className="grid grid-cols-[minmax(0,1.25fr)_minmax(0,0.55fr)_minmax(0,0.5fr)_minmax(0,0.5fr)_minmax(0,0.65fr)_minmax(0,1.55fr)_minmax(0,0.5fr)_5rem] items-center gap-4 border-b border-border-subtle bg-slate-50/70 px-5 py-2 text-xs font-semibold text-slate-500">
              <span>名称</span>
              <ColumnFilterHeader activeValue={resourceScope || 'all'} label="范围" onChange={(value) => updateFilter(setResourceScope, value === 'all' ? '' : value)} options={scopeFilterOptions} />
              <span>版本</span>
              <ColumnFilterHeader activeValue={compatibleFlinkVersion || 'all'} label="适用 Flink" onChange={(value) => updateFilter(setCompatibleFlinkVersion, value === 'all' ? '' : value)} options={flinkVersionFilterOptions} />
              <span>用途</span>
              <span>来源</span>
              <div className="text-right"><ColumnFilterHeader activeValue={resourceStatus || 'all'} label="启用状态" onChange={(value) => updateFilter(setResourceStatus, value === 'all' ? '' : value)} options={statusFilterOptions} /></div>
              <span className="text-right">操作</span>
            </div>
            {rows.length > 0 ? (
              rows.map((row) => {
                const selected = selectedResource?.id === row.id;
                return (
                  <div
                    key={row.id}
                    onClick={() => setSelectedId(row.id ?? null)}
                    className={cn(
                      'grid w-full cursor-pointer grid-cols-[minmax(0,1.25fr)_minmax(0,0.55fr)_minmax(0,0.5fr)_minmax(0,0.5fr)_minmax(0,0.65fr)_minmax(0,1.55fr)_minmax(0,0.5fr)_5rem] items-center gap-4 border-b border-border-subtle px-5 py-3 last:border-b-0 text-left text-sm transition-colors',
                      selected ? 'bg-primary/5' : 'hover:bg-slate-50',
                    )}
                    >
                    <span className="flex min-w-0 items-center gap-2 font-bold text-slate-900">
                      <span className="min-w-0 break-all">{row.resourceScope === 'PLATFORM' ? displayPlatformJarName(row.storageUri, row.resourceName) : row.resourceName}</span>
                    </span>
                    <span>{row.resourceScope === 'PLATFORM' ? <Badge tone="info" className="text-[10px]">系统</Badge> : <span className="text-slate-500">工作空间</span>}</span>
                    <span className="min-w-0 break-words text-slate-600">{row.resourceVersion}</span>
                    <span className="min-w-0 break-words text-slate-600">{row.compatibleFlinkVersion}</span>
                    <span className="min-w-0 break-words text-slate-600">{row.purpose || '未填写用途'}</span>
                    <span className="min-w-0 text-slate-600">{row.resourceScope === 'PLATFORM' ? <details className="group"><summary className="cursor-pointer list-none hover:text-primary">Flink {row.compatibleFlinkVersion} 运行时清单</summary><span className="mt-1 block break-all font-mono text-xs text-slate-500">{row.storageUri}</span></details> : <span className="break-all">{row.storageUri}</span>}</span>
                    <span className="text-right"><ConnectionStatusBadge status={flinkJarResourceStatusLabel(row.status)} /></span>
                    <span className="flex justify-end gap-2">
                      <ResourceActionButton
                        disabled={row.resourceScope === 'PLATFORM'}
                        label={row.resourceScope === 'PLATFORM' ? '平台级 JAR 不可编辑' : '编辑'}
                        onClick={(event) => {
                          event.stopPropagation();
                          openEdit(row);
                        }}
                      >
                        <Pencil className="h-3.5 w-3.5" />
                      </ResourceActionButton>
                      <ResourceActionButton
                        tone="danger"
                        disabled={row.resourceScope === 'PLATFORM'}
                        label={row.resourceScope === 'PLATFORM' ? '平台级 JAR 不可删除' : '删除'}
                        onClick={(event) => {
                          event.stopPropagation();
                          setPendingDeleteResource(row);
                        }}
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </ResourceActionButton>
                    </span>
                  </div>
                );
              })
            ) : (
              <div className="px-5 py-12 text-center text-sm font-medium text-slate-400">
                {hasFilters ? '没有匹配的 JAR 资源' : '暂无 Flink JAR 资源，请添加依赖资源。'}
              </div>
            )}
          </div>
        </div>
        <TablePagination
          disabled={resources.isLoading || resources.isFetching}
          end={Math.min(page * pageSize, total)}
          onPageChange={(nextPage) => {
            setSelectedId(null);
            setPage(nextPage);
          }}
          onPageSizeChange={(size) => {
            setSelectedId(null);
            setPage(1);
            setPageSize(size);
          }}
          page={page}
          pageCount={pageCount}
          pageSize={pageSize}
          start={(page - 1) * pageSize + 1}
          total={total}
        />
      </div>

      <FlinkJarUploadModal
        disabled={saving}
        file={uploadFile}
        form={form}
        onFileChange={handleUploadFileChange}
        onFormChange={setForm}
        onOpenChange={setUploadOpen}
        onSubmit={handleUpload}
        open={uploadOpen}
      />
      <FlinkJarFormModal
        disabled={saving}
        form={form}
        onFormChange={setForm}
        onOpenChange={(open) => {
          if (!open) setEditingResource(null);
        }}
        onSubmit={handleUpdate}
        open={Boolean(editingResource)}
        submitLabel="保存"
        title={`编辑 ${editingResource?.resourceName ?? ''}`}
      />
      <ConfirmModal confirmLabel="删除" description={`删除后将移除 Flink JAR「${pendingDeleteResource?.resourceName ?? ''}」。`} onClose={() => setPendingDeleteResource(null)} onConfirm={handleDelete} open={Boolean(pendingDeleteResource)} title="删除 Flink JAR 资源" tone="danger" />
    </div>
  );
}

function FlinkJarUploadModal({
  disabled,
  file,
  form,
  onFileChange,
  onFormChange,
  onOpenChange,
  onSubmit,
  open,
}: {
  disabled?: boolean;
  file: File | null;
  form: FlinkJarResourceRequest;
  onFileChange: (file: File | null) => void;
  onFormChange: (form: FlinkJarResourceRequest) => void;
  onOpenChange: (open: boolean) => void;
  onSubmit: () => void;
  open: boolean;
}) {
  const inferredName = inferJarResourceName(file?.name);
  const canSubmit = Boolean(file && (form.resourceName.trim() || inferredName));

  return (
    <Modal disabled={disabled} submitDisabled={disabled || !canSubmit} onOpenChange={onOpenChange} open={open} submitLabel="上传" title="上传 Flink JAR" onSubmit={onSubmit}>
      <div className="grid gap-4 md:grid-cols-2">
        <label className="block md:col-span-2">
          <span className="mb-1.5 flex items-center gap-1 text-[10px] font-bold uppercase tracking-wider text-muted-foreground">
            JAR 文件
            <span className="text-rose-500">*</span>
          </span>
          <input
            type="file"
            accept=".jar"
            disabled={disabled}
            onChange={(event) => onFileChange(event.target.files?.[0] ?? null)}
            className="block w-full rounded-lg border border-border bg-white px-3 py-2 text-sm font-medium text-slate-700 file:mr-3 file:rounded-md file:border-0 file:bg-primary/10 file:px-3 file:py-1.5 file:text-xs file:font-bold file:text-primary disabled:cursor-not-allowed disabled:opacity-50"
          />
          {file ? <span className="mt-1.5 block truncate text-xs font-semibold text-muted-foreground">{file.name}</span> : null}
          {!file && open ? <span className="mt-1.5 block text-[11px] font-medium text-rose-600">请选择 JAR 文件</span> : null}
        </label>
        <Field label="资源名称" value={form.resourceName} onChange={(event) => onFormChange({ ...form, resourceName: event.target.value })} placeholder={inferredName || 'custom-flink-connector'} required error={open && !form.resourceName.trim() && !inferredName ? '请输入资源名称' : undefined} />
        <Field label="版本" value={form.resourceVersion ?? ''} onChange={(event) => onFormChange({ ...form, resourceVersion: event.target.value })} placeholder="1.0.0" required />
        <Field label="兼容 Flink 版本" value={form.compatibleFlinkVersion ?? ''} onChange={(event) => onFormChange({ ...form, compatibleFlinkVersion: event.target.value })} placeholder="2.x" />
        <SelectField
          label="启用状态"
          value={form.status ?? 'ACTIVE'}
          onValueChange={(value) => onFormChange({ ...form, status: value })}
          required
          options={[
            { label: '启用', value: 'ACTIVE' },
            { label: '停用', value: 'INACTIVE' },
          ]}
        />
        <JarLoadTargetFields form={form} onFormChange={onFormChange} />
      </div>
    </Modal>
  );
}

function FlinkJarFormModal({
  disabled,
  form,
  onFormChange,
  onOpenChange,
  onSubmit,
  open,
  submitLabel,
  title,
}: {
  disabled?: boolean;
  form: FlinkJarResourceRequest;
  onFormChange: (form: FlinkJarResourceRequest) => void;
  onOpenChange: (open: boolean) => void;
  onSubmit: () => void;
  open: boolean;
  submitLabel: string;
  title: string;
}) {
  const canSubmit = Boolean(form.resourceName.trim() && form.purpose?.trim() && form.storageUri.trim());

  return (
    <Modal disabled={disabled} submitDisabled={disabled || !canSubmit} onOpenChange={onOpenChange} open={open} submitLabel={submitLabel} title={title} onSubmit={onSubmit}>
      <div className="grid gap-4 md:grid-cols-2">
        <Field label="资源名称" value={form.resourceName} onChange={(event) => onFormChange({ ...form, resourceName: event.target.value })} placeholder="custom-flink-connector" required error={open && !form.resourceName.trim() ? '请输入资源名称' : undefined} />
        <Field label="版本" value={form.resourceVersion ?? ''} onChange={(event) => onFormChange({ ...form, resourceVersion: event.target.value })} placeholder="1.0.0" required />
        <Field label="用途" value={form.purpose ?? ''} onChange={(event) => onFormChange({ ...form, purpose: event.target.value })} placeholder="例如：业务作业主包、Kafka Connector" required error={open && !form.purpose?.trim() ? '请说明该 JAR 的用途' : undefined} />
        <Field label="兼容 Flink 版本" value={form.compatibleFlinkVersion ?? ''} onChange={(event) => onFormChange({ ...form, compatibleFlinkVersion: event.target.value })} placeholder="2.x" />
        <SelectField
          label="启用状态"
          value={form.status ?? 'ACTIVE'}
          onValueChange={(value) => onFormChange({ ...form, status: value })}
          required
          options={[
            { label: '启用', value: 'ACTIVE' },
            { label: '停用', value: 'INACTIVE' },
          ]}
        />
        <JarLoadTargetFields form={form} onFormChange={onFormChange} />
        <div className="md:col-span-2">
          <Field label="S3 地址" value={form.storageUri} onChange={(event) => onFormChange({ ...form, storageUri: event.target.value })} placeholder="s3://rayflow-artifacts/flink-jars/test/connector-1.0.0.jar" required error={open && !form.storageUri.trim() ? '请输入 S3 地址' : undefined} />
        </div>
        <div className="md:col-span-2">
          <Field label="Checksum" value={form.checksum ?? ''} onChange={(event) => onFormChange({ ...form, checksum: event.target.value })} placeholder="sha256:..." />
        </div>
      </div>
    </Modal>
  );
}

function JarLoadTargetFields({
  form,
  onFormChange,
}: {
  form: FlinkJarResourceRequest;
  onFormChange: (form: FlinkJarResourceRequest) => void;
}) {
  return (
    <>
      <SelectField
        label="部署类型"
        value={form.loadTarget ?? 'USER_LIB'}
        onValueChange={(value) => onFormChange({ ...form, loadTarget: value, pluginDirectory: value === 'PLUGIN' ? form.pluginDirectory : '' })}
        required
        options={FLINK_JAR_USAGE_OPTIONS}
      />
      <div className="md:col-span-2 -mt-2 text-[11px] font-medium leading-5 text-muted-foreground">
        仅影响 K8s Application 的镜像目录；请在上方“用途”说明该 JAR 实际做什么。
      </div>
      {form.loadTarget === 'PLUGIN' ? (
        <Field
          label="插件目录"
          value={form.pluginDirectory ?? ''}
          onChange={(event) => onFormChange({ ...form, pluginDirectory: event.target.value })}
          placeholder="例如：s3-fs-hadoop"
          required
        />
      ) : null}
    </>
  );
}
