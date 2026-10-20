'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { Braces, Copy, LoaderCircle, Pencil, Play, Plus, RefreshCw, Trash2, X } from 'lucide-react';
import { Button, Field } from '@/components/ui';
import { buildFlinkUdfResource, deleteFlinkUdfDraft, deleteFlinkUdfResource, executeFlinkSqlPreview, listFlinkUdfDrafts, listFlinkUdfResources, saveFlinkUdfDraft, useListFlinkRuntimes, type FlinkUdfDraft, type FlinkUdfResource } from '@/shared/api';
import { getErrorMessage } from '@/lib/error-message';
import { toast } from '@/lib/toast';

type UdfResource = FlinkUdfResource;

type PreviewResult = {
  previewType?: string;
  columns?: Array<{ name: string; type?: string }>;
  data?: Array<Record<string, unknown>>;
  truncated?: boolean;
  message?: string;
};

type UdfDraft = { name: string; version: string; className: string; sourceCode: string };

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
  const initialDraft = useRef<UdfDraft>({ name: 'my_text_transform', version: '1.0.0', className: 'com.example.TextTransformFunction', sourceCode: starterSource });
  const clusters = useListFlinkRuntimes(undefined, { query: { enabled: true } });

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
      const created = await buildFlinkUdfResource({ udfName, udfVersion, className, sourceCode, clusterId: Number(clusterId) });
      setSelected(created); setEditorMode(null); setDraftId(null); setPreviewSql(createPreviewSql(created)); await reload(); toast.success(`已发布 ${created.udfName}:${created.udfVersion}，作业引用的旧版本保持不变`);
    } catch (error) { toast.error(getErrorMessage(error, 'UDF 编译失败')); }
    finally { setBuilding(false); }
  }

  function startNewUdf() {
    if (editorMode && isDraftDirty() && !confirmDiscardDraft()) return;
    setSelected(null);
    setEditorMode('create');
    setDraftId(null);
    initialDraft.current = { name: 'my_text_transform', version: '1.0.0', className: 'com.example.TextTransformFunction', sourceCode: starterSource };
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
    const draft = drafts.find((entry) => entry.udfName.toLowerCase() === latest.udfName.toLowerCase());
    setDraftId(draft?.id ?? null);
    setUdfName(latest.udfName);
    setUdfVersion(nextPatchVersion(latest.udfVersion));
    setClassName(draft?.className ?? latest.className);
    setSourceCode(draft?.sourceCode ?? latest.sourceCode);
    initialDraft.current = { name: latest.udfName, version: nextPatchVersion(latest.udfVersion), className: draft?.className ?? latest.className, sourceCode: draft?.sourceCode ?? latest.sourceCode };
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
    setDraftId(draft.id);
    setUdfName(draft.udfName);
    setUdfVersion(targetVersion);
    setClassName(draft.className);
    setSourceCode(draft.sourceCode);
    initialDraft.current = { name: draft.udfName, version: targetVersion, className: draft.className, sourceCode: draft.sourceCode };
    setPreview(null);
    setPreviewSql('');
  }

  async function saveDraft() {
    try {
      const saved = await saveFlinkUdfDraft({ udfName, className, sourceCode });
      setDraftId(saved.id);
      initialDraft.current = { name: udfName, version: udfVersion, className, sourceCode };
      await reload();
      toast.success('草稿已保存；它不会影响已发布版本和现有作业');
    } catch (error) { toast.error(getErrorMessage(error, '保存 UDF 草稿失败')); }
  }

  async function removeDraft() {
    if (draftId == null || !window.confirm(`删除 ${udfName} 草稿？`)) return;
    try {
      await deleteFlinkUdfDraft(draftId);
      setDraftId(null);
      setEditorMode(null);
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
    const initial = initialDraft.current;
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
  return <div className="space-y-4">
    <div className="rounded-lg border border-blue-200 bg-blue-50 px-4 py-3 text-sm leading-5 text-blue-950">
      此 UDF 草稿、发布版本和生成的 JAR 都归属当前工作空间。生成的 JAR 在「资源中心 → Flink JAR」管理；「工作空间文件」用于浏览 RustFS 中的普通文件，不展示编译生成的依赖资源。
    </div>
    <div className="grid gap-5 xl:grid-cols-[280px_minmax(0,1fr)]">
    <aside className="min-w-0">
      <section className="rounded-xl border border-border bg-white p-4 xl:sticky xl:top-4">
        <div className="flex items-center justify-between gap-2">
          <h2 className="text-lg font-semibold">UDF 列表</h2>
          <div className="flex items-center gap-1">
            <Button size="icon" variant="ghost" onClick={() => void reload()} disabled={loading || building || previewing} title="刷新列表" aria-label="刷新列表"><RefreshCw className={`h-4 w-4 ${loading ? 'animate-spin' : ''}`} /></Button>
            <Button size="icon" variant="secondary" onClick={startNewUdf} disabled={building || previewing} title="新建 UDF" aria-label="新建 UDF"><Plus className="h-4 w-4" /></Button>
          </div>
        </div>
        <p className="mt-1 text-xs leading-5 text-muted-foreground">同一函数名下管理草稿和多个发布版本；作业固定引用具体版本。</p>

        {drafts.length > 0 && <div className="mt-4">
          <h3 className="mb-2 text-xs font-semibold uppercase tracking-wide text-muted-foreground">草稿</h3>
          <div className="space-y-2">{drafts.map((draft) => <button key={draft.id} onClick={() => openDraft(draft)} className={`w-full rounded-lg border p-3 text-left ${draftId === draft.id && editorMode ? 'border-amber-400 bg-amber-50' : 'border-amber-200 bg-amber-50/50 hover:bg-amber-50'}`}>
            <span className="flex items-center justify-between gap-2"><span className="break-all text-sm font-medium">{draft.udfName}</span><span className="shrink-0 rounded bg-amber-100 px-1.5 py-0.5 text-[10px] text-amber-800">草稿</span></span>
            <span className="mt-1 block break-all text-[11px] text-muted-foreground">{draft.className}</span>
          </button>)}</div>
        </div>}

        <div className="mt-4">
          <h3 className="mb-2 text-xs font-semibold uppercase tracking-wide text-muted-foreground">已发布版本</h3>

        <div className="mt-3 space-y-2">
          {loading ? <p className="rounded-lg bg-slate-50 p-3 text-sm text-muted-foreground">加载中…</p>
            : loadError ? <p className="rounded-lg bg-red-50 p-3 text-sm text-red-700">列表加载失败，请点击上方刷新。</p>
            : resources.length === 0 ? <p className="rounded-lg border border-dashed border-border p-4 text-center text-sm text-muted-foreground">暂无 UDF 资源</p>
              : resourceGroups.map((group) => {
                const latest = group.versions[0];
                return <div key={group.name.toLowerCase()} className="overflow-hidden rounded-lg border border-border">
                  <button className={`flex w-full items-center justify-between gap-2 px-3 py-2.5 text-left hover:bg-slate-50 disabled:cursor-not-allowed ${selected && group.versions.some((item) => item.id === selected.id) ? 'bg-primary/5' : ''}`} disabled={building || previewing} onClick={() => {
                    if (editorMode && isDraftDirty() && !confirmDiscardDraft()) return;
                    setSelected(latest);
                    setEditorMode(null);
                    setPreview(null);
                    setPreviewSql(createPreviewSql(latest));
                  }}>
                    <span className="break-all text-sm font-semibold">{group.name}</span>
                    <span className="shrink-0 text-[11px] text-muted-foreground">{group.versions.length} 个版本</span>
                  </button>
                  <div className="border-t border-border bg-slate-50/70 p-2">
                    {group.versions.map((item) => <button key={item.id} className={`mb-1 flex w-full items-center justify-between gap-2 rounded px-2 py-1.5 text-left last:mb-0 hover:bg-white ${selected?.id === item.id ? 'bg-white text-primary ring-1 ring-primary/20' : ''}`} disabled={building || previewing} onClick={() => {
                      if (editorMode && isDraftDirty() && !confirmDiscardDraft()) return;
                      setSelected(item);
                      setEditorMode(null);
                      setPreview(null);
                      setPreviewSql(createPreviewSql(item));
                    }}>
                      <span className="text-xs font-medium">{item.udfVersion}{item.id === latest.id ? ' · 最新' : ''}</span>
                      {item.systemBuiltIn && <span className="rounded-full bg-primary/10 px-1.5 py-0.5 text-[10px] font-medium text-primary">Learning</span>}
                    </button>)}
                  </div>
                </div>;
              })}
        </div>
        </div>
      </section>
    </aside>

    <div className="min-w-0 space-y-5">
      {editorMode ? <section className="min-w-0 rounded-xl border border-border bg-white p-5">
        <div className="mb-5">
          <div className="flex items-start justify-between gap-3">
            <div>
              <h1 className="flex items-center gap-2 text-lg font-semibold"><Braces className="h-5 w-5 text-primary" />{editorMode === 'edit' ? `编辑 ${udfName}` : '新建 Java Scalar UDF'}</h1>
              <p className="mt-1 text-sm text-muted-foreground">先保存草稿；发布时才编译并生成不可变版本 {udfVersion}。已有发布版本和引用它的作业不受影响。</p>
            </div>
            <Button size="icon" variant="ghost" onClick={cancelEditing} disabled={building} title="取消编辑" aria-label="取消编辑"><X className="h-4 w-4" /></Button>
          </div>
        </div>

        <div className="grid gap-3 md:grid-cols-2 2xl:grid-cols-[1fr_1fr_1.5fr]">
          <Field label="SQL 函数名" value={udfName} onChange={(e) => setUdfName(e.target.value)} required disabled={building} />
          <Field label="发布版本" value={udfVersion} onChange={(e) => setUdfVersion(e.target.value)} required disabled={building} />
          <Field label="Java 类全名" value={className} onChange={(e) => setClassName(e.target.value)} required disabled={building} />
        </div>

        <label className="mt-4 block text-sm font-medium">
          Java 源码
          <textarea
            className="mt-1.5 min-h-[360px] w-full rounded-lg border border-border bg-slate-950 p-4 font-mono text-xs leading-5 text-slate-100 outline-none focus:ring-2 focus:ring-primary/30"
            value={sourceCode}
            onChange={(e) => setSourceCode(e.target.value)}
            disabled={building}
            spellCheck={false}
          />
        </label>

        {building && <div className="mt-4 flex items-start gap-3 rounded-lg border border-primary/20 bg-primary/5 p-3" role="status" aria-live="polite">
          <LoaderCircle className="mt-0.5 h-4 w-4 shrink-0 animate-spin text-primary" />
          <div>
            <p className="text-sm font-medium">正在编译并保存 JAR</p>
            <p className="mt-1 text-xs text-muted-foreground">已等待 {Math.floor(buildElapsedSeconds / 60)} 分 {buildElapsedSeconds % 60} 秒。当前接口不提供实时 Maven 日志；失败时会显示错误详情。</p>
          </div>
        </div>}

        <div className="mt-4 flex flex-wrap justify-end gap-2 border-t border-border pt-4">
          {draftId != null && <Button variant="ghost" onClick={() => void removeDraft()} disabled={building}><Trash2 className="h-4 w-4" />删除草稿</Button>}
          <Button variant="secondary" onClick={() => void saveDraft()} disabled={building}><Plus className="h-4 w-4" />保存草稿</Button>
        </div>

        <div className="mt-4 grid gap-4 border-t border-border pt-4 md:grid-cols-[minmax(0,1fr)_9rem] md:items-start">
          <div className="min-w-0">
            <label className="text-sm font-medium" htmlFor="udf-build-runtime">编译目标 Flink 运行时</label>
            <select id="udf-build-runtime" className="mt-1.5 h-10 w-full rounded-md border border-border bg-white px-3 text-sm" value={clusterId} onChange={(e) => setClusterId(e.target.value)} disabled={building}>
              <option value="">选择运行时版本</option>
              {runtimeList.map((item) => <option key={item.id} value={item.id}>{item.clusterName ?? item.name ?? item.id} · Flink {item.flinkVersion ?? '版本未知'}</option>)}
            </select>
            <p className="mt-1.5 text-xs leading-5 text-muted-foreground">Worker 使用该运行时的 Flink Table API 和 Java 17 编译。平台依赖管理单独管理 Connector，不决定编译版本；构建只编译源码，不执行 UDF。</p>
          </div>
          <Button className="mt-0 h-10 w-full whitespace-nowrap md:mt-[26px]" onClick={() => void build()} disabled={building || !clusterId}>
            {building ? <><LoaderCircle className="h-4 w-4 animate-spin" />编译中…</> : <><Play className="h-4 w-4" />发布版本</>}
          </Button>
        </div>
      </section> : selected ? <section className="min-w-0 rounded-xl border border-border bg-white p-5">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="min-w-0">
            <p className="text-xs font-medium uppercase tracking-wide text-muted-foreground">{selected.systemBuiltIn ? 'Learning 内置示例' : 'UDF 版本'}</p>
            <h1 className="mt-1 break-all text-xl font-semibold">{selected.udfName}<span className="ml-1 font-normal text-muted-foreground">:{selected.udfVersion}</span></h1>
            <p className="mt-1 break-all text-sm text-muted-foreground">{selected.className} · 兼容 Flink {selected.compatibleFlinkVersion}</p>
          </div>
          <div className="flex items-center gap-1">
            {!selected.systemBuiltIn && <>
                <Button size="icon" variant="secondary" onClick={() => editResource(selected)} disabled={previewing} title="基于最新版本编辑草稿" aria-label="基于最新版本编辑草稿"><Pencil className="h-4 w-4" /></Button>
                <Button size="icon" variant="ghost" className="text-red-600 hover:text-red-700" onClick={() => void remove(selected)} disabled={previewing} title="删除此版本" aria-label="删除此版本"><Trash2 className="h-4 w-4" /></Button>
              </>}
          </div>
        </div>

        <div className="mt-4 flex flex-wrap items-center justify-between gap-3 border-t border-border pt-4">
          <p className="text-sm font-medium">注册 SQL</p>
          <Button size="icon" variant="secondary" onClick={() => {
            void navigator.clipboard.writeText(`ADD JAR '${selected.jarStorageUri.replaceAll("'", "''")}';\nCREATE TEMPORARY FUNCTION ${selected.udfName} AS '${selected.className}';`);
            toast.success('已复制完整注册 SQL');
          }} title="复制注册 SQL" aria-label="复制注册 SQL"><Copy className="h-4 w-4" /></Button>
        </div>
        <pre className="mt-2 overflow-x-auto rounded-lg bg-slate-950 p-3 text-xs leading-5 text-slate-100"><code>{`ADD JAR '${selected.jarStorageUri}';\nCREATE TEMPORARY FUNCTION ${selected.udfName} AS '${selected.className}';`}</code></pre>

        <div className="mt-5 grid gap-4 border-t border-border pt-4 md:grid-cols-[minmax(0,1fr)_9rem] md:items-start">
          <div className="min-w-0">
            <label className="text-sm font-medium" htmlFor="udf-preview-runtime">试运行目标 Flink 运行时</label>
            <select id="udf-preview-runtime" className="mt-1.5 h-10 w-full rounded-md border border-border bg-white px-3 text-sm" value={clusterId} onChange={(e) => setClusterId(e.target.value)} disabled={previewing}>
              <option value="">选择运行时版本</option>
              {runtimeList.map((item) => <option key={item.id} value={item.id}>{item.clusterName ?? item.name ?? item.id} · Flink {item.flinkVersion ?? '版本未知'}</option>)}
            </select>
          </div>
          <Button className="mt-0 h-10 w-full whitespace-nowrap md:mt-[26px]" onClick={() => void runPreview()} disabled={previewing || !clusterId}>
            {previewing ? <><LoaderCircle className="h-4 w-4 animate-spin" />运行中…</> : <><Play className="h-4 w-4" />试运行</>}
          </Button>
        </div>

        <label className="mt-4 block text-sm font-medium" htmlFor="udf-preview-sql">试运行 SQL <span className="font-normal text-muted-foreground">（按 eval 参数签名调整）</span></label>
        <textarea id="udf-preview-sql" className="mt-1.5 min-h-36 w-full rounded-lg border border-border bg-slate-950 p-4 font-mono text-xs leading-5 text-slate-100 outline-none focus:ring-2 focus:ring-primary/30" value={previewSql} onChange={(event) => { setPreviewSql(event.target.value); setPreview(null); }} disabled={previewing} spellCheck={false} />

        {preview && <div className="mt-4 overflow-hidden rounded-lg border border-border">
          {typeof preview === 'string' ? <pre className="max-h-64 overflow-auto bg-red-50 p-4 text-sm leading-5 text-red-700">{preview}</pre>
            : <>
              <div className="overflow-x-auto">
                <table className="min-w-full text-left text-sm">
                  <thead className="bg-slate-50"><tr>{(preview.columns ?? []).map((column, index) => <th key={`${column.name}-${index}`} className="px-4 py-3 font-medium">{column.name}<span className="ml-1 text-xs font-normal text-muted-foreground">{column.type}</span></th>)}</tr></thead>
                  <tbody>{(preview.data ?? []).map((row, rowIndex) => <tr key={rowIndex} className="border-t border-border">{(preview.columns ?? []).map((column, columnIndex) => <td key={`${column.name}-${columnIndex}`} className="max-w-[28rem] break-words px-4 py-3">{row[column.name] === null ? 'NULL' : String(row[column.name] ?? '')}</td>)}</tr>)}</tbody>
                </table>
              </div>
              {!preview.data?.length && <p className="p-4 text-sm text-muted-foreground">试运行成功，没有返回数据行。</p>}
              {preview.truncated && <p className="border-t border-border px-4 py-2 text-xs text-muted-foreground">结果已按预览行数限制截断。</p>}
            </>}
        </div>}
      </section> : <section className="flex min-h-64 flex-col items-center justify-center rounded-xl border border-dashed border-border bg-white p-8 text-center">
        <Braces className="h-8 w-8 text-muted-foreground" />
        <h1 className="mt-3 text-lg font-semibold">管理 Flink UDF</h1>
        <p className="mt-1 max-w-md text-sm text-muted-foreground">从左侧按函数名查看和管理发布版本，或新建 UDF。</p>
      </section>}
    </div>
    </div>
  </div>;
}
