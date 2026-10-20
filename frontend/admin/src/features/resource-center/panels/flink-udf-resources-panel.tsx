'use client';

import { useCallback, useEffect, useRef, useState, type CSSProperties, type KeyboardEvent as ReactKeyboardEvent, type PointerEvent as ReactPointerEvent } from 'react';
import { Braces, Copy, FileCode2, LoaderCircle, Pencil, Play, Plus, RefreshCw, Save, Trash2, X } from 'lucide-react';
import { StreamLanguage } from '@codemirror/language';
import { java } from '@codemirror/legacy-modes/mode/clike';
import CodeMirror from '@uiw/react-codemirror';
import { Button, Field } from '@/components/ui';
import { buildFlinkUdfResource, deleteFlinkUdfDraft, deleteFlinkUdfResource, executeFlinkSqlPreview, listFlinkUdfDrafts, listFlinkUdfResources, saveFlinkUdfDraft, useListFlinkRuntimes, type FlinkUdfDraft, type FlinkUdfResource } from '@/shared/api';
import { getErrorMessage } from '@/lib/error-message';
import { toast } from '@/lib/toast';
import { CODE_EDITOR_BASIC_SETUP, CODE_EDITOR_VISUAL_EXTENSIONS } from '@/features/development/components/code-editor-config';
import { useDevelopmentEditorShortcuts } from '@/features/development/hooks/use-development-editor-shortcuts';
import { editorShortcutTooltip } from '@/features/development/lib/editor-shortcuts';
import { EditorToolButton } from '@/features/development/components/job-editor-shared';

type UdfResource = FlinkUdfResource;

type PreviewResult = {
  previewType?: string;
  columns?: Array<{ name: string; type?: string }>;
  data?: Array<Record<string, unknown>>;
  truncated?: boolean;
  message?: string;
};

type UdfDraft = { name: string; version: string; className: string; sourceCode: string };
type UdfSideTab = 'versions' | 'debug' | 'info';

const starterSource = `package com.example;

import org.apache.flink.table.functions.ScalarFunction;
import java.util.Locale;

public class TextTransformFunction extends ScalarFunction {
    public String eval(String operation, String value) {
        if (value == null) return null;
        if (operation == null) throw new IllegalArgumentException("operation must not be null");

        return switch (operation.toUpperCase(Locale.ROOT)) {
            case "UPPER" -> value.toUpperCase(Locale.ROOT);
            case "LOWER" -> value.toLowerCase(Locale.ROOT);
            case "TRIM" -> value.trim();
            case "NORMALIZE" -> value.trim().toLowerCase(Locale.ROOT);
            default -> throw new IllegalArgumentException("Unsupported operation: " + operation);
        };
    }
}`;

export function FlinkUdfResourcesPanel() {
  const [resources, setResources] = useState<UdfResource[]>([]);
  const [drafts, setDrafts] = useState<FlinkUdfDraft[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [building, setBuilding] = useState(false);
  const [buildElapsedSeconds, setBuildElapsedSeconds] = useState(0);
  const [udfName, setUdfName] = useState('my_text_transform');
  const [udfVersion, setUdfVersion] = useState('1.0.0');
  const [editorMode, setEditorMode] = useState<'create' | 'edit' | null>(null);
  const [draftId, setDraftId] = useState<number | null>(null);
  const [className, setClassName] = useState('com.example.TextTransformFunction');
  const [sourceCode, setSourceCode] = useState(starterSource);
  const [selected, setSelected] = useState<UdfResource | null>(null);
  const [clusterId, setClusterId] = useState('');
  const [preview, setPreview] = useState<PreviewResult | string | null>(null);
  const [previewSql, setPreviewSql] = useState('');
  const [previewing, setPreviewing] = useState(false);
  const [sideTab, setSideTab] = useState<UdfSideTab>('versions');
  const [leftWidth, setLeftWidth] = useState(250);
  const [rightWidth, setRightWidth] = useState(280);
  const [rightCollapsed, setRightCollapsed] = useState(false);
  const layoutRef = useRef<HTMLDivElement>(null);
  const [initialDraft, setInitialDraft] = useState<UdfDraft>({ name: 'my_text_transform', version: '1.0.0', className: 'com.example.TextTransformFunction', sourceCode: starterSource });
  const clusters = useListFlinkRuntimes(undefined, { query: { enabled: true } });

  useDevelopmentEditorShortcuts({
    save: { run: () => void saveDraft(), disabled: !editorMode || building },
  });

  useEffect(() => {
    if (!building) return;
    const startedAt = Date.now();
    const timer = window.setInterval(() => {
      setBuildElapsedSeconds(Math.floor((Date.now() - startedAt) / 1000));
    }, 1000);
    return () => window.clearInterval(timer);
  }, [building]);

  const reload = useCallback(async () => {
    setLoading(true);
    setLoadError(null);
    try {
      const [published, savedDrafts] = await Promise.all([listFlinkUdfResources(), listFlinkUdfDrafts()]);
      setResources(published);
      setDrafts(savedDrafts);
    }
    catch (error) {
      const message = getErrorMessage(error, '加载 UDF 资源失败');
      setLoadError(message);
      toast.error(message);
    }
    finally { setLoading(false); }
  }, []);
  useEffect(() => {
    const timer = window.setTimeout(() => void reload(), 0);
    return () => window.clearTimeout(timer);
  }, [reload]);

  async function build() {
    if (!clusterId) { toast.error('请先选择 UDF 编译目标 Flink 运行时'); return; }
    setBuildElapsedSeconds(0);
    setBuilding(true);
    try {
      const savedDraft = await saveFlinkUdfDraft({ id: draftId ?? undefined, udfName, className, sourceCode });
      setDraftId(savedDraft.id);
      const created = await buildFlinkUdfResource({ udfName, udfVersion, className, sourceCode, clusterId: Number(clusterId) });
      setSelected(created); setEditorMode(null); setDraftId(null); setPreviewSql(createPreviewSql(created)); await reload(); toast.success(`已发布 ${created.udfName}:${created.udfVersion}，作业引用的旧版本保持不变`);
    } catch (error) {
      await reload();
      toast.error(getErrorMessage(error, 'UDF 编译失败'));
    }
    finally { setBuilding(false); }
  }

  function startNewUdf() {
    if (editorMode && isDraftDirty() && !confirmDiscardDraft()) return;
    setSelected(null);
    setEditorMode('create');
    setSideTab('info');
    setDraftId(null);
    setInitialDraft({ name: 'my_text_transform', version: '1.0.0', className: 'com.example.TextTransformFunction', sourceCode: starterSource });
    setUdfName('my_text_transform');
    setUdfVersion('1.0.0');
    setClassName('com.example.TextTransformFunction');
    setSourceCode(starterSource);
    setPreview(null);
    setPreviewSql('');
  }

  function editResource(item: UdfResource) {
    const latest = latestVersionOf(item);
    setSelected(latest);
    setEditorMode('edit');
    setSideTab('info');
    const draft = drafts.find((entry) => entry.udfName.toLowerCase() === latest.udfName.toLowerCase());
    setDraftId(draft?.id ?? null);
    setUdfName(latest.udfName);
    setUdfVersion(nextPatchVersion(latest.udfVersion));
    setClassName(draft?.className ?? latest.className);
    setSourceCode(draft?.sourceCode ?? latest.sourceCode);
    setInitialDraft({ name: latest.udfName, version: nextPatchVersion(latest.udfVersion), className: draft?.className ?? latest.className, sourceCode: draft?.sourceCode ?? latest.sourceCode });
    setPreview(null);
    setPreviewSql(createPreviewSql(latest));
  }

  function nextPatchVersion(version: string) {
    const match = version.match(/^(\d+)\.(\d+)\.(\d+)$/);
    return match ? `${match[1]}.${match[2]}.${Number(match[3]) + 1}` : `${version}-next`;
  }

  function compareVersions(a: UdfResource, b: UdfResource) {
    const aParts = a.udfVersion.match(/^(\d+)\.(\d+)\.(\d+)$/)?.slice(1).map(Number);
    const bParts = b.udfVersion.match(/^(\d+)\.(\d+)\.(\d+)$/)?.slice(1).map(Number);
    if (aParts && bParts) {
      for (let index = 0; index < 3; index += 1) {
        if (aParts[index] !== bParts[index]) return bParts[index] - aParts[index];
      }
    }
    return (b.createdAt ?? '').localeCompare(a.createdAt ?? '');
  }

  function latestVersionOf(item: UdfResource) {
    return resources.filter((resource) => resource.udfName.toLowerCase() === item.udfName.toLowerCase())
      .sort(compareVersions)[0] ?? item;
  }

  function openDraft(draft: FlinkUdfDraft) {
    if (editorMode && isDraftDirty() && !confirmDiscardDraft()) return;
    const latestVersion = resources.filter((item) => item.udfName.toLowerCase() === draft.udfName.toLowerCase())
      .sort(compareVersions)[0]?.udfVersion;
    const targetVersion = latestVersion ? nextPatchVersion(latestVersion) : '1.0.0';
    setSelected(null);
    setEditorMode('edit');
    setSideTab('info');
    setDraftId(draft.id);
    setUdfName(draft.udfName);
    setUdfVersion(targetVersion);
    setClassName(draft.className);
    setSourceCode(draft.sourceCode);
    setInitialDraft({ name: draft.udfName, version: targetVersion, className: draft.className, sourceCode: draft.sourceCode });
    setPreview(null);
    setPreviewSql('');
  }

  async function saveDraft() {
    try {
      const saved = await saveFlinkUdfDraft({ id: draftId ?? undefined, udfName, className, sourceCode });
      setDraftId(saved.id);
      setInitialDraft({ name: udfName, version: udfVersion, className, sourceCode });
      await reload();
      setSideTab('versions');
      toast.success('草稿已保存，有新版本待发布；当前作业仍使用原发布版本');
    } catch (error) { toast.error(getErrorMessage(error, '保存 UDF 草稿失败')); }
  }

  async function removeDraft(draft: FlinkUdfDraft) {
    if (!window.confirm(`删除 ${draft.udfName} 草稿？`)) return;
    try {
      await deleteFlinkUdfDraft(draft.id);
      if (draftId === draft.id) {
        setDraftId(null);
        setEditorMode(null);
      }
      await reload();
      toast.success('草稿已删除');
    } catch (error) { toast.error(getErrorMessage(error, '删除草稿失败')); }
  }

  function cancelEditing() {
    if (isDraftDirty() && !confirmDiscardDraft()) return;
    setEditorMode(null);
    setPreview(null);
  }

  function confirmDiscardDraft() {
    return !editorMode || !isDraftDirty() || window.confirm('放弃当前未保存的 UDF 草稿？');
  }

  function isDraftDirty() {
    const initial = initialDraft;
    return udfName !== initial.name || udfVersion !== initial.version || className !== initial.className || sourceCode !== initial.sourceCode;
  }

  function createPreviewSql(item: UdfResource) {
    const registration = `CREATE TEMPORARY FUNCTION ${item.udfName} AS '${item.className}';`;
    if (item.systemBuiltIn) {
      return `${registration}\nSELECT\n  ${item.udfName}('UPPER', '  RayFlow UDF  ') AS uppercase_value,\n  ${item.udfName}('LOWER', '  RayFlow UDF  ') AS lowercase_value,\n  ${item.udfName}('TRIM', '  RayFlow UDF  ') AS trimmed_value,\n  ${item.udfName}('NORMALIZE', '  RayFlow UDF  ') AS normalized_value;`;
    }
    return `${registration}\nSELECT ${item.udfName}('UPPER', 'RayFlow UDF') AS result;`;
  }

  async function remove(item: UdfResource) {
    if (item.systemBuiltIn || !window.confirm(`删除 ${item.udfName}:${item.udfVersion}？`)) return;
    try { await deleteFlinkUdfResource(item.id); if (selected?.id === item.id) setSelected(null); setEditorMode(null); await reload(); }
    catch (error) { toast.error(getErrorMessage(error, '删除 UDF 失败')); }
  }

  async function runPreview() {
    if (!selected || !clusterId) { toast.error('请选择 Flink 运行时'); return; }
    if (!previewSql.trim()) { toast.error('请填写试运行 SQL'); return; }
    setPreviewing(true); setPreview(null);
    try {
      const result = await executeFlinkSqlPreview({ clusterId: Number(clusterId), sql: previewSql, jobName: `udf-preview-${selected.udfName}`, dependencyRefs: String(selected.jarResourceId), runtimeMode: 'BATCH', limit: 20, timeoutSeconds: 60 });
      setPreview(result as unknown as PreviewResult);
    } catch (error) { setPreview(getErrorMessage(error, 'UDF 试运行失败')); }
    finally { setPreviewing(false); }
  }

  const runtimeList = (clusters.data as { list?: Array<{ id?: number; clusterName?: string; name?: string; flinkVersion?: string }> } | undefined)?.list ?? [];
  const resourceGroups = Array.from(resources.reduce((groups, item) => {
    const key = item.udfName.toLowerCase();
    const group = groups.get(key) ?? { name: item.udfName, versions: [] as UdfResource[] };
    group.versions.push(item);
    groups.set(key, group);
    return groups;
  }, new Map<string, { name: string; versions: UdfResource[] }>()).values())
    .map((group) => ({ ...group, versions: group.versions.sort(compareVersions) }))
    .sort((a, b) => a.name.localeCompare(b.name));
  const functionEntries = Array.from(new Set([
    ...resourceGroups.map((group) => group.name.toLowerCase()),
    ...drafts.map((draft) => draft.udfName.toLowerCase()),
  ])).map((key) => {
    const group = resourceGroups.find((entry) => entry.name.toLowerCase() === key);
    const draft = drafts.find((entry) => entry.udfName.toLowerCase() === key);
    return { name: group?.name ?? draft!.udfName, versions: group?.versions ?? [], draft };
  }).sort((a, b) => a.name.localeCompare(b.name));
  const activeUdfName = editorMode ? udfName : selected?.udfName ?? '';
  const activeVersions = resourceGroups.find((group) => group.name.toLowerCase() === activeUdfName.toLowerCase())?.versions ?? [];
  const draftDirty = udfName !== initialDraft.name || udfVersion !== initialDraft.version || className !== initialDraft.className || sourceCode !== initialDraft.sourceCode;
  const draftStatus = draftDirty ? '有未保存更改' : draftId != null ? '草稿已保存' : '尚未保存草稿';

  function resizePanel(side: 'left' | 'right', event: ReactPointerEvent<HTMLDivElement>) {
    event.preventDefault();
    const onMove = (moveEvent: PointerEvent) => {
      const bounds = layoutRef.current?.getBoundingClientRect();
      if (!bounds) return;
      if (side === 'left') setLeftWidth(Math.max(190, Math.min(420, moveEvent.clientX - bounds.left)));
      else {
        setRightCollapsed(false);
        setRightWidth(Math.max(230, Math.min(440, bounds.right - moveEvent.clientX)));
      }
    };
    const onUp = () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
    };
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
  }

  function resizePanelByKeyboard(side: 'left' | 'right', event: ReactKeyboardEvent<HTMLDivElement>) {
    if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return;
    event.preventDefault();
    const delta = event.key === 'ArrowRight' ? 16 : -16;
    if (side === 'left') setLeftWidth((width) => Math.max(190, Math.min(420, width + delta)));
    else {
      setRightCollapsed(false);
      setRightWidth((width) => Math.max(230, Math.min(440, width - delta)));
    }
  }

  return <div className="space-y-4">
    <div className="rounded-lg border border-blue-200 bg-blue-50 px-4 py-3 text-sm leading-5 text-blue-950">
      此 UDF 草稿、发布版本和生成的 JAR 都归属当前工作空间。生成的 JAR 在「资源中心 → Flink JAR」管理；「工作空间文件」用于浏览 RustFS 中的普通文件，不展示编译生成的依赖资源。
    </div>
    <div ref={layoutRef} className="grid grid-cols-1 gap-y-5 xl:grid-cols-[minmax(0,var(--udf-left-width))_8px_minmax(420px,1fr)_8px_minmax(0,var(--udf-right-width))] xl:gap-x-0" style={{ '--udf-left-width': `${leftWidth}px`, '--udf-right-width': `${rightCollapsed ? 60 : rightWidth}px` } as CSSProperties}>
    <aside className="min-w-0">
      <section className="flex min-h-0 flex-col rounded-xl border border-border bg-white p-3 xl:sticky xl:top-4 xl:h-[calc(100vh-20rem)] xl:min-h-[420px] xl:overflow-hidden">
        <div className="flex items-center justify-between gap-2">
          <h2 className="text-lg font-semibold">UDF 列表</h2>
          <div className="flex items-center gap-1">
            <Button size="icon" variant="ghost" onClick={() => void reload()} disabled={loading || building || previewing} title="刷新列表" aria-label="刷新列表"><RefreshCw className={`h-4 w-4 ${loading ? 'animate-spin' : ''}`} /></Button>
            <Button size="icon" variant="secondary" onClick={startNewUdf} disabled={building || previewing} title="新建 UDF" aria-label="新建 UDF"><Plus className="h-4 w-4" /></Button>
          </div>
        </div>
        <p className="mt-1 text-xs leading-5 text-muted-foreground">函数、草稿与发布版本</p>

        <div className="mt-4 min-h-0 space-y-2 overflow-y-auto overscroll-contain xl:flex-1">
          {loading ? <p className="rounded-lg bg-slate-50 p-3 text-sm text-muted-foreground">加载中…</p>
            : loadError ? <p className="rounded-lg bg-red-50 p-3 text-sm text-red-700">列表加载失败，请点击上方刷新。</p>
            : functionEntries.length === 0 ? <p className="rounded-lg border border-dashed border-border p-4 text-center text-sm text-muted-foreground">暂无 UDF 资源</p>
              : functionEntries.map((entry) => {
                const active = activeUdfName.toLowerCase() === entry.name.toLowerCase();
                const latest = entry.versions[0];
                const selectedVersion = selected && entry.versions.some((item) => item.id === selected.id) ? selected : latest;
                return <div key={entry.name.toLowerCase()} className={`flex min-w-0 items-center gap-1 rounded-lg border p-1.5 transition-colors ${active ? 'border-primary bg-primary/5 ring-1 ring-primary/20' : 'border-border hover:border-slate-300'}`}>
                  <button onClick={() => {
                    if (editorMode && isDraftDirty() && !confirmDiscardDraft()) return;
                    if (entry.draft) { openDraft(entry.draft); return; }
                    if (!latest) return;
                    setSelected(latest);
                    setEditorMode(null);
                    setPreview(null);
                    setPreviewSql(createPreviewSql(latest));
                    setSideTab('info');
                  }} className="min-w-0 flex-1 p-1 text-left">
                  <span className="flex items-center justify-between gap-2"><span className="break-all text-sm font-semibold">{entry.name}</span>{entry.draft && <span className="shrink-0 rounded bg-amber-100 px-1.5 py-0.5 text-[10px] text-amber-800">待发布</span>}</span>
                    <span className="mt-1 block text-[11px] text-muted-foreground">{entry.versions.length ? `${entry.versions.length} 个发布版本 · 最新 ${entry.versions[0].udfVersion}` : '尚未发布'}</span>
                  </button>
                  <div className="flex shrink-0 items-center">
                    {entry.draft && <Button size="icon" variant="ghost" className="h-8 w-8 text-muted-foreground" onClick={() => void removeDraft(entry.draft!)} disabled={building || previewing} title={`删除 ${entry.name} 草稿`} aria-label={`删除 ${entry.name} 草稿`}><X className="h-4 w-4" /></Button>}
                    {selectedVersion && !selectedVersion.systemBuiltIn && <Button size="icon" variant="ghost" className="h-8 w-8 text-red-600 hover:text-red-700" onClick={() => void remove(selectedVersion)} disabled={building || previewing} title={`删除 ${selectedVersion.udfVersion} 版本`} aria-label={`删除 ${selectedVersion.udfVersion} 版本`}><Trash2 className="h-4 w-4" /></Button>}
                  </div>
                </div>;
              })}
        </div>
      </section>
    </aside>

    <div role="separator" aria-label="调整 UDF 列表宽度" aria-orientation="vertical" aria-valuemin={190} aria-valuemax={420} aria-valuenow={leftWidth} tabIndex={0} onPointerDown={(event) => resizePanel('left', event)} onKeyDown={(event) => resizePanelByKeyboard('left', event)} className="group hidden cursor-col-resize touch-none items-center justify-center outline-none xl:flex"><span className="h-12 w-1 rounded-full bg-slate-200 transition-colors group-hover:bg-primary/50 group-focus:bg-primary" /></div>

    <div className="min-w-0 space-y-5 xl:sticky xl:top-4 xl:h-[calc(100vh-20rem)] xl:min-h-[420px] xl:overflow-y-auto xl:overscroll-contain">
      {editorMode ? <section className="flex min-w-0 flex-col overflow-hidden rounded-xl border border-border bg-white xl:h-full">
        <div className="flex min-h-[44px] shrink-0 items-center justify-between gap-3 border-b border-slate-100 bg-zinc-50/70 px-4 py-2">
          <div className="flex min-w-0 items-center gap-2">
            <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded border border-primary/10 bg-primary/5"><FileCode2 className="h-3.5 w-3.5 text-primary" /></span>
            <span className="shrink-0 rounded-md border border-primary/20 bg-primary/5 px-2 py-0.5 text-[9px] font-bold uppercase tracking-wide text-primary">Java</span>
            <span className="truncate text-[13px] font-semibold text-slate-900">{className.split('.').at(-1) || 'UDF'}.java</span>
            <span className="hidden truncate text-[11px] text-slate-500 sm:inline">{udfName} · {editorMode === 'edit' ? '编辑草稿' : '新建 UDF'}</span>
          </div>
          <span className={`shrink-0 text-[11px] ${draftDirty || draftId == null ? 'text-amber-700' : 'text-emerald-700'}`}>{draftStatus}</span>
        </div>
        <div className="flex min-h-[38px] shrink-0 items-center justify-between gap-3 border-b border-border bg-slate-50/50 px-3 py-1">
          <div className="flex items-center gap-1">
            <EditorToolButton onClick={() => void saveDraft()} disabled={building} className="flex h-7 w-7 items-center justify-center p-0 text-slate-600 transition-colors hover:bg-slate-100 hover:text-slate-900 disabled:opacity-30" tooltip={editorShortcutTooltip('保存草稿', 'save')}>
              {building ? <LoaderCircle className="h-4 w-4 animate-spin" /> : <Save className="h-4 w-4" />}
            </EditorToolButton>
            <span className="ml-1 text-[11px] text-muted-foreground">保存草稿</span>
          </div>
          <div className="flex items-center gap-1">
            {building && <span className="mr-2 text-[11px] text-primary">编译中 {Math.floor(buildElapsedSeconds / 60)}:{String(buildElapsedSeconds % 60).padStart(2, '0')}</span>}
            <Button size="icon" variant="ghost" onClick={cancelEditing} disabled={building} title="取消编辑" aria-label="取消编辑"><X className="h-4 w-4" /></Button>
          </div>
        </div>
        <div className="min-h-[360px] flex-1 overflow-hidden bg-slate-950">
          <CodeMirror
            className="h-full"
            value={sourceCode}
            height="100%"
            onChange={setSourceCode}
            basicSetup={CODE_EDITOR_BASIC_SETUP}
            extensions={[StreamLanguage.define(java), ...CODE_EDITOR_VISUAL_EXTENSIONS]}
            editable={!building}
            aria-label="Java UDF 源码"
          />
        </div>
        <div className="flex h-7 shrink-0 items-center justify-between border-t border-slate-700 bg-slate-900 px-3 text-[10px] text-slate-300">
          <span>Java · {sourceCode.split('\n').length} 行</span>
          <span>先保存草稿，再从右侧版本页签发布 · Ctrl/⌘+S 保存</span>
        </div>
        {building && <p className="sr-only" role="status" aria-live="polite">正在编译并保存 JAR</p>}
      </section> : selected ? <section className="min-w-0 rounded-xl border border-border bg-white p-5">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="min-w-0"><p className="text-xs font-medium uppercase tracking-wide text-muted-foreground">已发布源码</p><h1 className="mt-1 break-all text-xl font-semibold">{selected.udfName}<span className="ml-1 font-normal text-muted-foreground">:{selected.udfVersion}</span></h1></div>
          <div className="flex items-center gap-1">
            {!selected.systemBuiltIn && <Button size="icon" variant="secondary" onClick={() => editResource(selected)} disabled={previewing} title="基于最新版本编辑草稿" aria-label="基于最新版本编辑草稿"><Pencil className="h-4 w-4" /></Button>}
            <Button size="icon" variant="secondary" onClick={() => {
              void navigator.clipboard.writeText(`ADD JAR '${selected.jarStorageUri.replaceAll("'", "''")}';\nCREATE TEMPORARY FUNCTION ${selected.udfName} AS '${selected.className}';`);
              toast.success('已复制完整注册 SQL');
            }} title="复制注册 SQL" aria-label="复制注册 SQL"><Copy className="h-4 w-4" /></Button>
          </div>
        </div>
        <label className="mt-5 block text-sm font-medium">Java 源码</label>
        <pre className="mt-2 max-h-[70vh] min-h-[480px] overflow-auto rounded-lg bg-slate-950 p-4 font-mono text-xs leading-5 text-slate-100"><code>{selected.sourceCode}</code></pre>
      </section> : <section className="flex min-h-64 flex-col items-center justify-center rounded-xl border border-dashed border-border bg-white p-8 text-center">
        <Braces className="h-8 w-8 text-muted-foreground" />
        <h1 className="mt-3 text-lg font-semibold">管理 Flink UDF</h1>
        <p className="mt-1 max-w-md text-sm text-muted-foreground">从左侧按函数名查看和管理发布版本，或新建 UDF。</p>
      </section>}
    </div>

    <div role="separator" aria-label="调整版本面板宽度" aria-orientation="vertical" aria-valuemin={230} aria-valuemax={440} aria-valuenow={rightWidth} tabIndex={0} onPointerDown={(event) => resizePanel('right', event)} onKeyDown={(event) => resizePanelByKeyboard('right', event)} className="group hidden cursor-col-resize touch-none items-center justify-center outline-none xl:flex"><span className="h-12 w-1 rounded-full bg-slate-200 transition-colors group-hover:bg-primary/50 group-focus:bg-primary" /></div>

    <aside className="min-w-0">
      <section className="flex min-w-0 flex-col rounded-xl border border-border bg-white p-2 xl:sticky xl:top-4 xl:h-[calc(100vh-20rem)] xl:min-h-[420px] xl:overflow-hidden">
        <div className="flex min-h-0 flex-1 gap-2">
          {!rightCollapsed && <div className="min-h-0 min-w-0 flex-1 overflow-y-auto p-2">

        {sideTab === 'versions' && <div className="pt-4">
          <h2 className="text-base font-semibold">版本管理</h2>
          {activeUdfName ? <>
            <p className="mt-1 break-all text-xs text-muted-foreground">{activeUdfName}</p>
            {drafts.find((draft) => draft.udfName.toLowerCase() === activeUdfName.toLowerCase()) && <div className="mt-3 rounded-md border border-amber-200 bg-amber-50 p-3 text-xs leading-5 text-amber-900">草稿已保存，有新版本待发布。发布后才会生成新 JAR；当前作业仍引用原版本。</div>}
            <div className="mt-3 space-y-1">
              {activeVersions.map((item, index) => <button key={item.id} className={`flex w-full items-center justify-between rounded-md border px-3 py-2 text-left text-sm ${selected?.id === item.id && !editorMode ? 'border-primary bg-primary/5 text-primary' : 'border-transparent hover:bg-slate-50'}`} onClick={() => {
                if (editorMode && isDraftDirty() && !confirmDiscardDraft()) return;
                setSelected(item);
                setEditorMode(null);
                setDraftId(null);
                setPreview(null);
                setPreviewSql(createPreviewSql(item));
              }}><span>{item.udfVersion}</span>{index === 0 && <span className="text-[10px] text-muted-foreground">最新</span>}</button>)}
              {activeVersions.length === 0 && <p className="rounded-md bg-slate-50 px-3 py-2 text-xs text-muted-foreground">尚无已发布版本</p>}
            </div>
            {drafts.find((draft) => draft.udfName.toLowerCase() === activeUdfName.toLowerCase()) && !editorMode && <Button className="mt-3 w-full" variant="secondary" onClick={() => {
              const draft = drafts.find((entry) => entry.udfName.toLowerCase() === activeUdfName.toLowerCase());
              if (draft) openDraft(draft);
            }}><Pencil className="h-4 w-4" />继续编辑草稿</Button>}
            {editorMode && <div className="mt-4 space-y-3 border-t border-border pt-4">
              <Field label="待发布版本" value={udfVersion} onChange={(event) => setUdfVersion(event.target.value)} required disabled={building} />
              <label className="block text-xs font-medium" htmlFor="udf-build-runtime">编译目标 Flink 运行时</label>
              <select id="udf-build-runtime" className="h-10 w-full rounded-md border border-border bg-white px-3 text-sm" value={clusterId} onChange={(event) => setClusterId(event.target.value)} disabled={building}>
                <option value="">选择运行时版本</option>
                {runtimeList.map((item) => <option key={item.id} value={item.id}>{item.clusterName ?? item.name ?? item.id} · Flink {item.flinkVersion ?? '版本未知'}</option>)}
              </select>
              <p className="text-[11px] leading-4 text-muted-foreground">Worker 使用所选运行时的 Flink Table API 和 Java 17 编译。</p>
              <Button className="w-full" onClick={() => void build()} disabled={building || !clusterId}>
                {building ? <><LoaderCircle className="h-4 w-4 animate-spin" />编译中…</> : <><Play className="h-4 w-4" />{activeVersions.length ? '发布新版本' : '发布首个版本'}</>}
              </Button>
            </div>}
          </> : <p className="mt-3 text-sm text-muted-foreground">选择或新建 UDF 后管理版本。</p>}
        </div>}

        {sideTab === 'debug' && <div className="pt-4">
          <h2 className="text-base font-semibold">调试已发布版本</h2>
          {selected && !editorMode ? <>
            <p className="mt-1 break-all text-xs text-muted-foreground">{selected.udfName}:{selected.udfVersion}</p>
            <label className="mt-4 block text-xs font-medium" htmlFor="udf-preview-runtime">SQL Gateway 运行时</label>
            <select id="udf-preview-runtime" className="mt-1.5 h-10 w-full rounded-md border border-border bg-white px-2 text-xs" value={clusterId} onChange={(event) => setClusterId(event.target.value)} disabled={previewing}>
              <option value="">选择运行时版本</option>
              {runtimeList.map((item) => <option key={item.id} value={item.id}>{item.clusterName ?? item.name ?? item.id} · Flink {item.flinkVersion ?? '未知'}</option>)}
            </select>
            <label className="mt-4 block text-xs font-medium" htmlFor="udf-preview-sql">SQL（按 eval 签名调整）</label>
            <textarea id="udf-preview-sql" className="mt-1.5 min-h-56 w-full rounded-lg border border-border bg-slate-950 p-3 font-mono text-[11px] leading-4 text-slate-100 outline-none focus:ring-2 focus:ring-primary/30" value={previewSql} onChange={(event) => { setPreviewSql(event.target.value); setPreview(null); }} disabled={previewing} spellCheck={false} />
            <Button className="mt-3 w-full" onClick={() => void runPreview()} disabled={previewing || !clusterId}>
              {previewing ? <><LoaderCircle className="h-4 w-4 animate-spin" />运行中…</> : <><Play className="h-4 w-4" />试运行</>}
            </Button>
            {preview && <pre className={`mt-3 max-h-64 overflow-auto rounded-lg p-3 text-[11px] leading-4 ${typeof preview === 'string' ? 'bg-red-50 text-red-700' : 'bg-slate-50 text-slate-800'}`}>{typeof preview === 'string' ? preview : JSON.stringify(preview, null, 2)}</pre>}
          </> : <p className="mt-3 text-sm text-muted-foreground">先选择一个已发布版本，再试运行 SQL。</p>}
        </div>}

        {sideTab === 'info' && <div className="pt-4">
          <h2 className="text-base font-semibold">基础信息</h2>
          {activeUdfName ? editorMode ? <div className="mt-3 space-y-3">
            <Field label="SQL 函数名" value={udfName} onChange={(event) => setUdfName(event.target.value)} required disabled={building} />
            <Field label="Java 类全名" value={className} onChange={(event) => setClassName(event.target.value)} required disabled={building} />
            <div className="rounded-md bg-slate-50 p-3 text-xs leading-5 text-muted-foreground">这些信息属于当前草稿。发布后会形成不可变版本，旧版本信息保持不变。</div>
            {draftId != null && <p className="text-xs font-medium text-amber-700">草稿尚未发布</p>}
          </div> : <>
            <dl className="mt-3 space-y-3 text-sm">
              <div><dt className="text-xs text-muted-foreground">SQL 函数名</dt><dd className="mt-0.5 break-all font-medium">{activeUdfName}</dd></div>
              <div><dt className="text-xs text-muted-foreground">Java 类全名</dt><dd className="mt-0.5 break-all">{selected?.className ?? '—'}</dd></div>
              {selected && <>
                <div><dt className="text-xs text-muted-foreground">当前版本</dt><dd className="mt-0.5">{selected.udfVersion}</dd></div>
                <div><dt className="text-xs text-muted-foreground">兼容 Flink</dt><dd className="mt-0.5">{selected.compatibleFlinkVersion}</dd></div>
                <div><dt className="text-xs text-muted-foreground">JAR 资源 ID</dt><dd className="mt-0.5">{selected.jarResourceId}</dd></div>
              </>}
            </dl>
            {selected && !selected.systemBuiltIn && <Button className="mt-4 w-full" variant="secondary" onClick={() => editResource(selected)}><Pencil className="h-4 w-4" />编辑基础信息和源码</Button>}
          </> : <p className="mt-3 text-sm text-muted-foreground">选择或新建 UDF 后显示。</p>}
        </div>}
          </div>}
          <div className={`flex shrink-0 flex-col gap-1 ${rightCollapsed ? '' : 'border-l border-border pl-2'}`} role="tablist" aria-label="UDF 侧边面板" aria-orientation="vertical">
            {([['info', '基础信息'], ['versions', '版本'], ['debug', '调试']] as const).map(([key, label]) => <button key={key} role="tab" aria-selected={sideTab === key} title={rightCollapsed ? `展开${label}` : sideTab === key ? `收起${label}` : `切换到${label}`} className={`relative flex h-20 w-7 items-center justify-center rounded-md text-xs font-medium ${sideTab === key ? 'bg-primary/10 text-primary' : 'text-muted-foreground hover:bg-slate-50 hover:text-foreground'}`} onClick={() => {
              if (rightCollapsed) { setSideTab(key); setRightCollapsed(false); }
              else if (sideTab === key) setRightCollapsed(true);
              else setSideTab(key);
            }}><span style={{ writingMode: 'vertical-rl' }}>{label}</span>{key === 'versions' && drafts.some((draft) => draft.udfName.toLowerCase() === activeUdfName.toLowerCase()) && <span className="absolute right-0.5 top-1 h-1.5 w-1.5 rounded-full bg-amber-500" aria-label="有新版本待发布" />}</button>)}
          </div>
        </div>
      </section>
    </aside>
    </div>
  </div>;
}
