'use client';

import { useMemo, useRef, useState } from 'react';
import { Braces, Copy, HelpCircle, Loader2, Pencil, Plus, Trash2 } from 'lucide-react';
import { Badge, Button, Modal, Field, Textarea, Tooltip } from '@/components/ui';
import { FloatingMenu } from '@/components/ui/floating-menu';
import { normalizeVariableName } from '@/features/development/lib/variables';
import type { VariableDraft } from '@/features/development/types';
import { useListVariableJobReferences, type VariableResponse } from '@/shared/api';
import { jobTypeLabel } from '@/shared/domain/job-labels';
import { toast } from '@/lib/toast';
import { useTenantStore } from '@/stores/tenant-store';

const EMPTY_DRAFT: VariableDraft = {
  name: '',
  value: '',
  description: '',
};

const VARIABLE_GUIDE_EXAMPLES = [
  { label: '引用自定义变量', value: '${catalog_name}' },
  { label: '当前日期', value: '${yyyy-MM-dd}' },
  { label: '当前时间', value: '${now:yyyy-MM-dd HH:mm:ss}' },
  { label: '1 小时前', value: '${now-1h:yyyy-MM-dd HH:mm:ss}' },
  { label: '明天日期', value: '${now+1d:yyyy-MM-dd}' },
];

interface VariablesPanelProps {
  currentPlaceholders: string[];
  deleting: boolean;
  isLoading: boolean;
  onCreate: (draft: VariableDraft) => Promise<void>;
  onDelete: (id: number) => Promise<void>;
  onOpenJob: (id: number) => void;
  onUpdate: (id: number, draft: VariableDraft) => Promise<void>;
  variables: VariableResponse[];
}

export function VariablesPanel({
  currentPlaceholders,
  deleting,
  isLoading,
  onCreate,
  onDelete,
  onOpenJob,
  onUpdate,
  variables,
}: VariablesPanelProps) {
  const [editingId, setEditingId] = useState<number | null>(null);
  const [draft, setDraft] = useState<VariableDraft>(EMPTY_DRAFT);
  const [submitting, setSubmitting] = useState(false);
  const [modalOpen, setModalOpen] = useState(false);
  const [guideOpen, setGuideOpen] = useState(false);
  const [referenceVariable, setReferenceVariable] = useState<VariableResponse | null>(null);
  const [copyMenuKey, setCopyMenuKey] = useState<string | null>(null);
  const copyMenuTriggerRef = useRef<HTMLElement | null>(null);
  const tenantSlug = useTenantStore((state) => state.selectedTenantSlug) ?? 'default';
  const referenceId = referenceVariable?.id;
  const references = useListVariableJobReferences(referenceId ?? 0, {
    query: {
      enabled: Boolean(referenceId),
      queryKey: ['listVariableJobReferences', tenantSlug, referenceId],
      staleTime: 0,
    },
  });

  const unresolved = useMemo(
    () => currentPlaceholders.filter((name) => !variables.some((item) => item.variableName === name)),
    [currentPlaceholders, variables],
  );

  const duplicateName = variables.some(
    (item) => item.id !== editingId && item.variableName === normalizeVariableName(draft.name),
  );

  function closeModal() {
    setModalOpen(false);
    setEditingId(null);
    setDraft(EMPTY_DRAFT);
  }

  function openCreate() {
    setEditingId(null);
    setDraft(EMPTY_DRAFT);
    setModalOpen(true);
  }

  function openEdit(variable: VariableResponse) {
    if (!variable.id || variable.systemBuiltIn) return;
    setEditingId(variable.id);
    setDraft({
      name: variable.variableName ?? '',
      value: variable.variableValue ?? '',
      description: variable.description ?? '',
    });
    setModalOpen(true);
  }

  async function handleSubmit() {
    const normalizedName = normalizeVariableName(draft.name);
    if (!normalizedName || duplicateName) return;

    setSubmitting(true);
    try {
      if (editingId) {
        await onUpdate(editingId, draft);
      } else {
        await onCreate(draft);
      }
      closeModal();
    } finally {
      setSubmitting(false);
    }
  }

  async function handleCopy(text: string | undefined, label: string) {
    if (!text) return;
    try {
      await navigator.clipboard.writeText(text);
      toast.success(`已复制${label}`);
    } catch {
      toast.error('复制失败');
    }
  }

  function buildCopiedVariableName(variableName?: string) {
    const sourceName = normalizeVariableName(variableName ?? 'variable') || 'variable';
    const existingNames = new Set(variables.map((item) => item.variableName).filter(Boolean));
    let nextName = `${sourceName}_copy`;
    let index = 2;
    while (existingNames.has(nextName)) {
      nextName = `${sourceName}_copy_${index}`;
      index += 1;
    }
    return nextName;
  }

  async function handleCopyVariable(variable: VariableResponse) {
    setCopyMenuKey(null);
    await onCreate({
      name: buildCopiedVariableName(variable.variableName),
      value: variable.variableValue ?? '',
      description: variable.description ?? '',
    });
  }

  return (
    <>
      <div className="flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden">
        <div className="flex h-14 min-w-0 shrink-0 items-center justify-between gap-2 border-b border-border bg-white px-3">
          <div className="min-w-0 flex-1">
            <div className="text-xs font-semibold text-foreground">变量</div>
            <div className="mt-0.5 text-[10px] text-muted-foreground">使用 `${'{var_name}'}` 在 SQL 中占位</div>
          </div>
          <Tooltip content="变量使用指南">
            <Button
              onClick={() => setGuideOpen(true)}
              variant="secondary"
              size="icon"
              className="h-8 w-8 shrink-0"
              aria-label="变量使用指南"
            >
              <HelpCircle className="h-4 w-4" />
            </Button>
          </Tooltip>
          <Tooltip content="新增变量">
            <Button
              onClick={openCreate}
              variant="secondary"
              size="icon"
              className="h-8 w-8 shrink-0"
              aria-label="新增变量"
            >
              <Plus className="h-4 w-4" />
            </Button>
          </Tooltip>
        </div>

        <div className="min-h-0 flex-1 overflow-y-auto p-3">
          <div className="space-y-3">
            <div className="rounded-lg border border-border bg-white p-3">
              <div className="mb-3 flex items-center gap-2">
                <div className="rounded-md bg-primary/10 p-1.5 text-primary">
                  <Braces className="h-3.5 w-3.5" />
                </div>
                <div className="text-xs font-bold text-foreground">当前 SQL 引用</div>
              </div>
              {currentPlaceholders.length === 0 ? (
                <div className="text-xs text-muted-foreground">当前 SQL 未使用变量。</div>
              ) : (
                <div className="flex flex-wrap gap-2">
                  {currentPlaceholders.map((name) => {
                    const resolved = variables.some((item) => item.variableName === name);
                    return (
                      <span
                        key={name}
                        className={`inline-flex items-center rounded-md px-2 py-1 text-[11px] font-semibold ${
                          resolved ? 'bg-emerald-50 text-emerald-700' : 'bg-amber-50 text-amber-700'
                        }`}
                      >
                        {`\${${name}}`}
                      </span>
                    );
                  })}
                </div>
              )}
              {unresolved.length > 0 ? (
                <div className="mt-3 rounded-md border border-amber-200 bg-amber-50 px-3 py-2 text-[11px] font-medium text-amber-700">
                  未定义变量：{unresolved.map((name) => `\${${name}}`).join('、')}
                </div>
              ) : null}
            </div>

            <div className="space-y-2">
              {isLoading ? (
                <div className="flex items-center justify-center rounded-lg border border-border bg-white px-4 py-8 text-muted-foreground">
                  <Loader2 className="h-4 w-4 animate-spin" />
                </div>
              ) : variables.length === 0 ? (
                <div className="rounded-lg border border-dashed border-border bg-zinc-50/80 px-4 py-8 text-center text-xs text-muted-foreground">
                  还没有变量
                </div>
              ) : (
                variables.map((variable) => {
                  const systemBuiltIn = Boolean(variable.systemBuiltIn);
                  const variableKey = String(variable.id ?? variable.variableName ?? 'variable');
                  const copyMenuOpen = copyMenuKey === variableKey;
                  return (
                    <div key={variableKey} className="overflow-visible rounded-lg border border-border bg-white px-3 py-2.5 shadow-sm">
                      <div className="flex items-center gap-2.5">
                        <div className="min-w-0 flex-1">
                          <div className="flex min-w-0 items-center gap-2">
                            <Tooltip asChild content={variable.variableName ?? '-'}><div className="truncate text-xs font-bold leading-5 text-foreground">
                              {variable.variableName ?? '-'}
                            </div></Tooltip>
                            {systemBuiltIn ? <Badge tone="info" className="shrink-0 text-[10px]">系统</Badge> : null}
                          </div>
                        <div className="mt-1">
                          <Tooltip asChild content={`\${${variable.variableName ?? ''}}`}><span
                            className="inline-flex max-w-full overflow-hidden rounded bg-zinc-100 px-1.5 py-0.5 text-[10px] font-semibold text-muted-foreground"

                          >
                            <span className="truncate">{`\${${variable.variableName ?? ''}}`}</span>
                          </span></Tooltip>
                        </div>
                        {typeof variable.referenceJobCount === 'number' && variable.id ? (
                          <button type="button" className="mt-1 rounded text-[11px] font-medium text-primary hover:underline focus-visible:outline focus-visible:outline-2 focus-visible:outline-primary" onClick={() => setReferenceVariable(variable)}>
                            引用 {variable.referenceJobCount} 个作业
                          </button>
                        ) : null}
                      </div>

                      <div className="flex shrink-0 items-center gap-0.5">
                        <div className="relative" onClick={(event) => event.stopPropagation()}>
                          <Tooltip content="复制">
                            <Button
                              onClick={(event) => {
                                copyMenuTriggerRef.current = event.currentTarget;
                                setCopyMenuKey(copyMenuOpen ? null : variableKey);
                              }}
                              variant="secondary"
                              size="icon"
                              className="h-7 w-7"
                              aria-label="复制"
                              aria-expanded={copyMenuOpen}
                            >
                              <Copy className="h-3.5 w-3.5 text-muted-foreground" />
                            </Button>
                          </Tooltip>
                          <FloatingMenu
                            align="end"
                            className="p-1.5 text-left"
                            onClose={() => setCopyMenuKey(null)}
                            open={copyMenuOpen}
                            triggerRef={copyMenuTriggerRef}
                            width={112}
                          >
                              <button
                                type="button"
                                onClick={() => {
                                  setCopyMenuKey(null);
                                  void handleCopy(`\${${variable.variableName ?? ''}}`, '变量引用');
                                }}
                                className="flex h-8 w-full items-center rounded-md px-2 text-xs font-semibold text-muted-foreground transition hover:bg-zinc-50 hover:text-foreground"
                              >
                                变量引用
                              </button>
                              <button
                                type="button"
                                onClick={() => void handleCopyVariable(variable)}
                                className="flex h-8 w-full items-center rounded-md px-2 text-xs font-semibold text-muted-foreground transition hover:bg-zinc-50 hover:text-foreground"
                              >
                                复制变量
                              </button>
                          </FloatingMenu>
                        </div>
                        <Tooltip content={systemBuiltIn ? '系统内置变量不可编辑' : '编辑'}>
                          <Button onClick={() => openEdit(variable)} disabled={systemBuiltIn} variant="secondary" size="icon" className="h-7 w-7" aria-label="编辑">
                            <Pencil className="h-3.5 w-3.5 text-muted-foreground" />
                          </Button>
                        </Tooltip>
                        <Tooltip content={systemBuiltIn ? '系统内置变量不可删除' : '删除'}>
                          <Button
                            onClick={() => variable.id && void onDelete(variable.id)}
                            disabled={deleting || !variable.id || systemBuiltIn}
                            variant="secondary"
                            size="icon"
                            className="h-7 w-7"
                            aria-label="删除"
                          >
                            {deleting ? <Loader2 className="h-3.5 w-3.5 animate-spin text-muted-foreground/60" /> : <Trash2 className="h-3.5 w-3.5 text-rose-500" />}
                          </Button>
                        </Tooltip>
                      </div>
                    </div>
                    </div>
                  );
                })
              )}
            </div>
          </div>
        </div>
      </div>

      <Modal
        open={modalOpen}
        onOpenChange={(open) => {
          if (!open) closeModal();
        }}
        title={editingId ? '编辑变量' : '新增变量'}
        submitLabel={editingId ? '保存变量' : '创建变量'}
        onSubmit={() => void handleSubmit()}
        closeDisabled={submitting}
        submitDisabled={submitting || !normalizeVariableName(draft.name) || duplicateName}
        size="lg"
      >
        <div className="space-y-4">
          <Field
            label="变量名"
            placeholder="catalog_name"
            value={draft.name}
            onChange={(event) => setDraft((current) => ({ ...current, name: event.target.value }))}
            required
            error={!normalizeVariableName(draft.name) ? '请输入变量名' : duplicateName ? '变量名已存在' : undefined}
          />

          <Textarea
            label="变量值"
            placeholder="支持较长文本、JSON 或 SQL 片段"
            value={draft.value}
            onChange={(event) => setDraft((current) => ({ ...current, value: event.target.value }))}
            className="min-h-40"
            required
          />

          <Textarea
            label="说明"
            placeholder="可选，用于解释变量用途"
            value={draft.description}
            onChange={(event) => setDraft((current) => ({ ...current, description: event.target.value }))}
            className="min-h-24"
          />

          {duplicateName ? (
            <div className="rounded-md border border-amber-200 bg-amber-50 px-3 py-2 text-[11px] font-medium text-amber-700">
              变量名已存在，请更换
            </div>
          ) : null}
        </div>
      </Modal>

      <Modal open={referenceVariable !== null} onOpenChange={(open) => { if (!open) setReferenceVariable(null); }}
        title={`引用「${referenceVariable?.variableName ?? ''}」的作业`} size="lg" showFooter={false}
      >
        {references.isPending ? (
          <div role="status" className="py-6 text-center text-sm text-muted-foreground">正在加载引用作业…</div>
        ) : references.isError ? (
          <div className="flex items-center justify-between gap-3 py-3 text-sm text-muted-foreground">
            <span>读取引用作业失败</span>
            <Button size="sm" variant="secondary" onClick={() => void references.refetch()}>重试</Button>
          </div>
        ) : references.data?.length ? (
          <ul className="divide-y divide-border">
            {references.data.map((job) => (
              <li key={job.id} className="flex items-center justify-between gap-3 py-2.5 text-sm">
                <button type="button" className="min-w-0 truncate text-left font-medium text-primary hover:underline" onClick={() => {
                  if (job.id == null) return;
                  setReferenceVariable(null);
                  onOpenJob(job.id);
                }}>{job.jobName ?? '未命名作业'}</button>
                <span className="shrink-0 text-xs text-muted-foreground">{jobTypeLabel(job.jobType)}</span>
              </li>
            ))}
          </ul>
        ) : (
          <div className="py-6 text-center text-sm text-muted-foreground">暂无作业引用此变量</div>
        )}
      </Modal>

      <Modal
        open={guideOpen}
        onOpenChange={setGuideOpen}
        title="变量使用指南"
        size="lg"
        showFooter={false}
      >
        <div className="space-y-4">
          <div className="grid gap-3 sm:grid-cols-3">
            <div className="rounded-lg border border-border bg-slate-50/70 p-3">
              <div className="text-xs font-bold text-foreground">自定义变量</div>
              <div className="mt-2 font-mono text-xs font-semibold text-slate-700">${'{变量名}'}</div>
              <div className="mt-2 text-xs font-medium leading-5 text-muted-foreground">引用变量面板中维护的值。</div>
            </div>
            <div className="rounded-lg border border-border bg-slate-50/70 p-3">
              <div className="text-xs font-bold text-foreground">日期格式宏</div>
              <div className="mt-2 font-mono text-xs font-semibold text-slate-700">${'{yyyy-MM-dd}'}</div>
              <div className="mt-2 text-xs font-medium leading-5 text-muted-foreground">按指定格式输出当前时间。</div>
            </div>
            <div className="rounded-lg border border-border bg-slate-50/70 p-3">
              <div className="text-xs font-bold text-foreground">相对时间宏</div>
              <div className="mt-2 font-mono text-xs font-semibold text-slate-700">${'{now-1h:yyyy-MM-dd HH:mm:ss}'}</div>
              <div className="mt-2 text-xs font-medium leading-5 text-muted-foreground">基于当前时间加减后输出。</div>
            </div>
          </div>

          <div className="rounded-lg border border-border bg-white p-3">
            <div className="text-xs font-bold text-foreground">规则</div>
            <div className="mt-2 grid gap-2 text-xs font-medium leading-5 text-muted-foreground">
              <div>变量会在校验、预览、提交和发布前由后端替换。</div>
              <div>变量值可以继续包含时间宏，例如变量 older_than 的值设为 `${'{now-1h:yyyy-MM-dd HH:mm:ss}'}`。</div>
              <div>相对时间写法为 `${'{now±数量单位:输出格式}'}`，单位支持 d、h、m、s。</div>
            </div>
          </div>

          <div className="grid gap-2">
            <div className="text-xs font-bold text-foreground">可复制示例</div>
            {VARIABLE_GUIDE_EXAMPLES.map((example) => (
              <button
                key={example.label}
                type="button"
                onClick={() => void handleCopy(example.value, example.label)}
                className="flex min-w-0 items-center justify-between gap-3 rounded-lg border border-border-subtle bg-white px-3 py-2 text-left transition hover:border-primary/20 hover:bg-primary/5"
              >
                <span className="shrink-0 text-xs font-bold text-slate-500">{example.label}</span>
                <span className="min-w-0 truncate font-mono text-xs font-semibold text-slate-700">{example.value}</span>
              </button>
            ))}
          </div>
        </div>
      </Modal>
    </>
  );
}
