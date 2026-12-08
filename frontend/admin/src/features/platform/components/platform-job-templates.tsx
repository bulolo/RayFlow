'use client';

import { useMemo, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { ArrowLeft, FileCode2, Pencil, Plus, Trash2 } from 'lucide-react';
import { toast } from '@/lib/toast';
import {
  type JobTemplateRequest,
  type JobTemplateResponse,
  getListJobTemplatesQueryKey,
  getListJobTemplateCategoriesQueryKey,
  useCreateJobTemplate,
  useDeleteJobTemplate,
  useListJobTemplateCategories,
  useListJobTemplates,
  useUpdateJobTemplate,
} from '@/shared/api';
import { Badge, Button, ConfirmModal, Field, SelectField, SectionCard, SectionHeader, SqlCodeEditor } from '@/components/ui';
import { TableEmpty, TablePagination, TableShell } from '@/components/data-display/table-shell';
import { getErrorMessage } from '@/lib/error-message';
import { ShellCodeEditor } from '@/components/ui/shell-code-editor';

type TemplateForm = Required<Pick<JobTemplateRequest, 'templateName' | 'templateCategory' | 'content'>> &
  Omit<JobTemplateRequest, 'templateName' | 'templateCategory' | 'content'>;

const emptyTemplateForm: TemplateForm = {
  jobType: 'SQL',
  content: '',
  mainClass: '',
  udfFunctionName: '',
  description: '',
  jobTags: '',
  sortOrder: 100,
  status: 'ACTIVE',
  templateCategory: '',
  templateName: '',
};

function templateToForm(template: JobTemplateResponse): TemplateForm {
  return {
    jobType: template.jobType ?? 'SQL',
    content: template.content ?? '',
    mainClass: template.mainClass ?? '',
    udfFunctionName: template.udfFunctionName ?? '',
    description: template.description ?? '',
    jobTags: template.jobTags ?? '',
    sortOrder: template.sortOrder ?? 100,
    status: template.status ?? 'ACTIVE',
    templateCategory: template.templateCategory ?? '',
    templateName: template.templateName ?? '',
  };
}

function statusTone(status?: string): 'success' | 'neutral' {
  return status === 'ACTIVE' ? 'success' : 'neutral';
}

function statusLabel(status?: string) {
  return status === 'ACTIVE' ? '启用' : '停用';
}

export function PlatformJobTemplates() {
  const queryClient = useQueryClient();
  const [jobType, setJobType] = useState('ALL');
  const [keyword, setKeyword] = useState('');
  const [category, setCategory] = useState('');
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(10);
  const [formOpen, setFormOpen] = useState(false);
  const [editing, setEditing] = useState<JobTemplateResponse | null>(null);
  const [pendingDelete, setPendingDelete] = useState<JobTemplateResponse | null>(null);
  const [form, setForm] = useState<TemplateForm>(emptyTemplateForm);

  const templates = useListJobTemplates({
    jobType,
    isPager: 1,
    page,
    size: pageSize,
    keyword: keyword.trim() || undefined,
    category: category || undefined,
    sort: 'sortOrder',
    order: 'asc',
  });
  const categoryTemplates = useListJobTemplateCategories({ jobType });
  const createTemplate = useCreateJobTemplate();
  const updateTemplate = useUpdateJobTemplate();
  const deleteTemplate = useDeleteJobTemplate();

  const rows = useMemo(() => templates.data?.list ?? [], [templates.data?.list]);
  const categories = useMemo(
    () => categoryTemplates.data ?? [],
    [categoryTemplates.data],
  );
  const total = templates.data?.pagination?.total ?? rows.length;
  const pageCount = Math.max(1, Math.ceil(total / pageSize));
  const pageStart = total ? (page - 1) * pageSize + 1 : 0;
  const pageEnd = Math.min(page * pageSize, total);

  const templateNameError = form.templateName.trim() ? '' : '请输入模板名称';
  const categoryError = form.templateCategory.trim() ? '' : '请输入模板分类';
  const contentError = form.content.trim() ? '' : '请输入模板内容';
  const udfInfoError = form.jobType === 'FLINK_UDF' && (!form.mainClass?.trim() || !form.udfFunctionName?.trim());
  const canSubmit = !templateNameError && !categoryError && !contentError && !udfInfoError;
  const saving = createTemplate.isPending || updateTemplate.isPending || deleteTemplate.isPending;

  function openCreate() {
    setEditing(null);
    setForm({ ...emptyTemplateForm, jobType: jobType === 'ALL' ? 'SQL' : jobType });
    setFormOpen(true);
  }

  function openEdit(template: JobTemplateResponse) {
    setEditing(template);
    setForm(templateToForm(template));
    setFormOpen(true);
  }

  function closeForm() {
    setFormOpen(false);
    setEditing(null);
    setForm(emptyTemplateForm);
  }

  async function handleSubmit() {
    if (!canSubmit) return;
    try {
      if (editing?.id) {
        await updateTemplate.mutateAsync({ id: editing.id, data: form });
        toast.success(`模板「${form.templateName}」已保存`);
      } else {
        await createTemplate.mutateAsync({ data: form });
        toast.success(`模板「${form.templateName}」已创建`);
      }
      setJobType(form.jobType ?? 'SQL');
      setCategory('');
      setPage(1);
      closeForm();
      await refreshTemplates();
    } catch (error) {
      toast.error(getErrorMessage(error, editing ? '保存作业模板失败' : '创建作业模板失败'));
    }
  }

  async function handleDelete() {
    if (!pendingDelete?.id) return;
    try {
      await deleteTemplate.mutateAsync({ id: pendingDelete.id });
      toast.success(`模板「${pendingDelete.templateName ?? pendingDelete.id}」已删除`);
      setPendingDelete(null);
      setCategory('');
      setPage(1);
      await refreshTemplates();
    } catch (error) {
      toast.error(getErrorMessage(error, '删除作业模板失败'));
    }
  }

  async function refreshTemplates() {
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: getListJobTemplatesQueryKey() }),
      queryClient.invalidateQueries({ queryKey: getListJobTemplateCategoriesQueryKey() }),
      queryClient.invalidateQueries({ queryKey: ['development-job-templates'] }),
    ]);
  }

  return (
    <div className="max-w-6xl space-y-6">
      <SectionHeader
        title={formOpen ? (editing ? '编辑作业模板' : '新增作业模板') : '作业模板'}
        description={formOpen ? '维护作业模板分类和内容。' : '按分类维护 Flink SQL、Flink UDF、StarRocks SQL 和 Shell 作业模板。'}
        action={
          formOpen ? (
            <Button onClick={closeForm} className="h-9 px-4 text-xs font-bold">
              <ArrowLeft className="h-4 w-4" />
              返回列表
            </Button>
          ) : (
            <Button variant="primary" onClick={openCreate}>
              <Plus className="h-4 w-4" />
              新增作业模板
            </Button>
          )
        }
      />

      {formOpen ? (
        <div className="grid gap-6 xl:grid-cols-[minmax(0,1fr)_320px]">
          <div className="space-y-6">
            <SectionCard title="基础信息">
              <div className="grid gap-4 p-5 md:grid-cols-2">
                <Field label="模板名称" value={form.templateName} required error={templateNameError} onChange={(event) => setForm((current) => ({ ...current, templateName: event.target.value }))} />
                <SelectField label="模板类型" value={form.jobType ?? 'SQL'} required onValueChange={(value) => setForm((current) => ({ ...current, jobType: value }))} options={[{ label: 'Flink SQL', value: 'SQL' }, { label: 'Flink UDF', value: 'FLINK_UDF' }, { label: 'StarRocks SQL', value: 'STARROCKS_SQL' }, { label: 'Shell', value: 'SHELL' }]} />
                <Field label="模板分类" placeholder="例如：Paimon 批式" value={form.templateCategory} required error={categoryError} onChange={(event) => setForm((current) => ({ ...current, templateCategory: event.target.value }))} />
                <Field label="标签" placeholder="batch,paimon,quickstart" value={form.jobTags ?? ''} onChange={(event) => setForm((current) => ({ ...current, jobTags: event.target.value }))} />
                <Field label="排序" type="number" value={String(form.sortOrder ?? 100)} onChange={(event) => setForm((current) => ({ ...current, sortOrder: Number(event.target.value) || 100 }))} />
                <SelectField label="状态" value={form.status ?? 'ACTIVE'} required onValueChange={(value) => setForm((current) => ({ ...current, status: value }))} options={[{ label: '启用', value: 'ACTIVE' }, { label: '停用', value: 'INACTIVE' }]} />
                <div className="md:col-span-2">
                  <Field label="描述" value={form.description ?? ''} onChange={(event) => setForm((current) => ({ ...current, description: event.target.value }))} />
                </div>
                {form.jobType === 'FLINK_UDF' ? <>
                  <Field label="SQL 函数名" value={form.udfFunctionName ?? ''} required placeholder="my_text_transform" onChange={(event) => setForm((current) => ({ ...current, udfFunctionName: event.target.value }))} />
                  <Field label="Java 类全名" value={form.mainClass ?? ''} required placeholder="com.example.MyFunction" onChange={(event) => setForm((current) => ({ ...current, mainClass: event.target.value }))} />
                </> : null}
              </div>
            </SectionCard>

            <SectionCard title="模板内容">
              <div className="p-5">
                <div className="mb-1.5 flex items-center gap-1 text-[10px] font-bold uppercase tracking-wider text-muted-foreground">
                 作业模板内容
                  <span className="text-rose-500">*</span>
                </div>
                <div className="h-[420px] overflow-hidden rounded-lg border border-border bg-slate-950">
                  {form.jobType === 'SHELL' ? <ShellCodeEditor content={form.content} onChange={(content) => setForm((current) => ({ ...current, content }))} /> : form.jobType === 'FLINK_UDF' ? <textarea aria-label="Java UDF 模板源码" className="h-full w-full resize-none bg-slate-950 p-4 font-mono text-xs leading-5 text-slate-100 outline-none" value={form.content} onChange={(event) => setForm((current) => ({ ...current, content: event.target.value }))} /> : <SqlCodeEditor
                    content={form.content}
                    onChange={(content) => setForm((current) => ({ ...current, content }))}
                    placeholder="-- 编写 SQL 模板"
                  />}
                </div>
                {contentError ? <span className="mt-1.5 block text-[11px] font-medium text-rose-600">{contentError}</span> : null}
              </div>
            </SectionCard>

            <div className="flex justify-end gap-2">
              <Button onClick={closeForm} className="h-9 px-4 text-xs font-bold">取消</Button>
              <Button variant="primary" onClick={() => void handleSubmit()} disabled={saving || !canSubmit} className="h-9 px-4 text-xs font-bold shadow-sm">
                {editing ? '保存' : '创建'}
              </Button>
            </div>
          </div>

          <section className="rounded-lg border border-primary/15 bg-primary/5 p-5">
            <div className="flex items-start gap-3">
              <FileCode2 className="mt-0.5 h-4.5 w-4.5 text-primary" />
              <div>
                <div className="text-sm font-bold text-slate-900">作业模板分类建议</div>
                <p className="mt-1 text-xs leading-5 text-slate-600">
                  {form.jobType === 'STARROCKS_SQL'
                    ? 'StarRocks SQL 可按入门查询和数据质量校验分类。请先在「资源中心 → 数据源」配置 StarRocks 连接，再在作业中选择连接。查询 Paimon 表时，请使用该连接中已配置的 Paimon Catalog。'
                    : 'Flink SQL 可按 Paimon 入湖、Kafka Source 分类。Shell 可按入门、巡检、运维分类。连接和运行配置在作业中维护。'}
                </p>
              </div>
            </div>
          </section>
        </div>
      ) : (
        <>
          <div className="grid items-end gap-3 sm:grid-cols-2 lg:grid-cols-[minmax(0,1fr)_160px_220px]">
            <div className="min-w-0 sm:col-span-2 lg:col-span-1">
              <Field
                label="搜索"
                type="search"
                onChange={(event) => {
                  setKeyword(event.target.value);
                  setPage(1);
                }}
                placeholder="搜索模板名称、分类或标签"
                value={keyword}
              />
            </div>
            <SelectField
              label="模板类型"
              value={jobType}
              onValueChange={(value) => { setJobType(value); setCategory(''); setPage(1); }}
              options={[{ label: '全部类型', value: 'ALL' }, { label: 'Flink SQL', value: 'SQL' }, { label: 'Flink UDF', value: 'FLINK_UDF' }, { label: 'StarRocks SQL', value: 'STARROCKS_SQL' }, { label: 'Shell', value: 'SHELL' }]}
            />
            <SelectField
              label="分类筛选"
              value={category}
              onValueChange={(value) => {
                setCategory(value);
                setPage(1);
              }}
              options={[{ label: '全部分类', value: '' }, ...categories.map((item) => ({ label: item, value: item }))]}
            />
          </div>

          <SectionCard title="模板列表">
            <TableShell className="rounded-none border-0 shadow-none">
              <table className="w-full border-collapse text-left text-sm">
                <thead className="border-b border-border-subtle bg-slate-50/70 text-xs font-semibold text-slate-500">
                  <tr>
                    <th className="px-5 py-3 font-semibold">作业模板</th>
                    <th className="px-5 py-3 font-semibold">分类</th>
                    <th className="px-5 py-3 font-semibold">状态</th>
                    <th className="px-5 py-3 text-right font-semibold">操作</th>
                  </tr>
                </thead>
                <tbody>
                  {rows.length ? (
                    rows.map((template) => (
                      <tr key={template.id} className="border-b border-border-subtle last:border-0">
                        <td className="px-5 py-3">
                          <div className="font-semibold text-foreground">{template.templateName ?? '-'}</div>
                          <div className="mt-1 max-w-md truncate text-xs text-muted-foreground">{template.description || template.jobTags || '-'}</div>
                        </td>
                        <td className="px-5 py-3 text-muted-foreground">{template.templateCategory ?? '-'}</td>
                        <td className="px-5 py-3"><Badge tone={statusTone(template.status)}>{statusLabel(template.status)}</Badge></td>
                        <td className="px-5 py-3">
                          <div className="flex justify-end gap-1.5">
                            <Button size="icon" variant="secondary" className="h-8 w-8" title="编辑" onClick={() => openEdit(template)}>
                              <Pencil className="h-4 w-4" />
                            </Button>
                            <Button size="icon" variant="ghost" className="h-8 w-8" title="删除" onClick={() => setPendingDelete(template)}>
                              <Trash2 className="h-4 w-4 text-rose-500" />
                            </Button>
                          </div>
                        </td>
                      </tr>
                    ))
                  ) : (
                    <TableEmpty colSpan={4} message="暂无作业模板，新增后会在对应类型的新建作业弹窗中按分类展示。" />
                  )}
                </tbody>
              </table>
            </TableShell>
            <TablePagination
              disabled={templates.isFetching}
              end={pageEnd}
              onPageChange={setPage}
              onPageSizeChange={(size) => {
                setPageSize(size);
                setPage(1);
              }}
              page={page}
              pageCount={pageCount}
              pageSize={pageSize}
              start={pageStart}
              total={total}
            />
          </SectionCard>
        </>
      )}

      <ConfirmModal
        open={Boolean(pendingDelete)}
        title="删除作业模板"
        description={`删除后将移除模板「${pendingDelete?.templateName ?? ''}」。`}
        confirmLabel="删除"
        tone="danger"
        onClose={() => setPendingDelete(null)}
        onConfirm={() => void handleDelete()}
      />
    </div>
  );
}
