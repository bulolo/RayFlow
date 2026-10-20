'use client';

import { useCallback, useEffect, useState } from 'react';
import { Braces, Copy, LoaderCircle, Play, Plus, RefreshCw, Trash2 } from 'lucide-react';
import { Button, Field } from '@/components/ui';
import { apiClient } from '@/shared/api/client';
import { useListFlinkRuntimes } from '@/shared/api';
import { getErrorMessage } from '@/lib/error-message';
import { toast } from '@/lib/toast';

type UdfResource = {
  id: number; udfName: string; udfVersion: string; className: string; functionKind: string;
  sourceCode: string; compatibleFlinkVersion: string; jarResourceId: number; jarChecksum: string;
  systemBuiltIn: boolean; jarStorageUri: string;
};

type PreviewResult = {
  previewType?: string;
  columns?: Array<{ name: string; type?: string }>;
  data?: Array<Record<string, unknown>>;
  truncated?: boolean;
  message?: string;
};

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
  const [loading, setLoading] = useState(true);
  const [building, setBuilding] = useState(false);
  const [buildElapsedSeconds, setBuildElapsedSeconds] = useState(0);
  const [udfName, setUdfName] = useState('my_text_transform');
  const [udfVersion, setUdfVersion] = useState('1.0.0');
  const [className, setClassName] = useState('com.example.TextTransformFunction');
  const [sourceCode, setSourceCode] = useState(starterSource);
  const [selected, setSelected] = useState<UdfResource | null>(null);
  const [clusterId, setClusterId] = useState('');
  const [preview, setPreview] = useState<PreviewResult | string | null>(null);
  const [previewing, setPreviewing] = useState(false);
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
    try { setResources(await apiClient<UdfResource[]>('/api/flink/udf-resources')); }
    catch (error) { toast.error(getErrorMessage(error, '加载 UDF 资源失败')); }
    finally { setLoading(false); }
  }, []);
  useEffect(() => { void reload(); }, [reload]);

  async function build() {
    if (!clusterId) { toast.error('请先选择 UDF 编译目标 Flink 运行时'); return; }
    setBuildElapsedSeconds(0);
    setBuilding(true);
    try {
      const created = await apiClient<UdfResource>('/api/flink/udf-resources', {
        method: 'POST', body: JSON.stringify({ udfName, udfVersion, className, sourceCode, clusterId: Number(clusterId) }),
      });
      setSelected(created); await reload(); toast.success('UDF 编译成功，JAR 已登记到当前工作空间');
    } catch (error) { toast.error(getErrorMessage(error, 'UDF 编译失败')); }
    finally { setBuilding(false); }
  }

  function startNewUdf() {
    setSelected(null);
    setUdfName('my_text_transform');
    setUdfVersion('1.0.0');
    setClassName('com.example.TextTransformFunction');
    setSourceCode(starterSource);
    setPreview(null);
  }

  async function remove(item: UdfResource) {
    if (item.systemBuiltIn || !window.confirm(`删除 ${item.udfName}:${item.udfVersion}？`)) return;
    try { await apiClient(`/api/flink/udf-resources/${item.id}`, { method: 'DELETE' }); if (selected?.id === item.id) setSelected(null); await reload(); }
    catch (error) { toast.error(getErrorMessage(error, '删除 UDF 失败')); }
  }

  async function runPreview() {
    if (!selected || !clusterId) { toast.error('请选择 Flink 运行时'); return; }
    setPreviewing(true); setPreview(null);
    const sql = `CREATE TEMPORARY FUNCTION ${selected.udfName} AS '${selected.className}';\nSELECT\n  ${selected.udfName}('UPPER', '  RayFlow UDF  ') AS uppercase_value,\n  ${selected.udfName}('LOWER', '  RayFlow UDF  ') AS lowercase_value,\n  ${selected.udfName}('TRIM', '  RayFlow UDF  ') AS trimmed_value,\n  ${selected.udfName}('NORMALIZE', '  RayFlow UDF  ') AS normalized_value;`;
    try {
      const result = await apiClient<Record<string, unknown>>('/api/flink/sql:preview', {
        method: 'POST', body: JSON.stringify({ clusterId: Number(clusterId), sql, jobName: `udf-preview-${selected.udfName}`, dependencyRefs: String(selected.jarResourceId), runtimeMode: 'BATCH', limit: 20, timeoutSeconds: 60 }),
      });
      setPreview(result);
    } catch (error) { setPreview(getErrorMessage(error, 'UDF 试运行失败')); }
    finally { setPreviewing(false); }
  }

  const runtimeList = (clusters.data as { list?: Array<{ id?: number; clusterName?: string; name?: string; flinkVersion?: string }> } | undefined)?.list ?? [];
  return <div className="grid gap-5 xl:grid-cols-[minmax(0,1.1fr)_minmax(360px,.9fr)]">
    <section className="rounded-xl border border-border bg-white p-5">
      <div className="mb-4 flex items-center justify-between"><div><h2 className="flex items-center gap-2 text-lg font-semibold"><Braces className="h-5 w-5 text-primary"/>Java Scalar UDF</h2><p className="mt-1 text-sm text-muted-foreground">一次创建一个独立 UDF：SQL 函数名、Java 类和版本。保存后会作为一条资源出现在右侧列表。</p></div><Button size="sm" variant="secondary" onClick={() => void reload()}><RefreshCw className="h-4 w-4"/>刷新</Button></div>
      <div className="grid gap-3 sm:grid-cols-3"><Field label="SQL 函数名" value={udfName} onChange={e=>setUdfName(e.target.value)} required/><Field label="版本" value={udfVersion} onChange={e=>setUdfVersion(e.target.value)} required/><Field label="Java 类全名" value={className} onChange={e=>setClassName(e.target.value)} required/></div>
      <label className="mt-4 block text-sm font-medium">Java 源码<textarea className="mt-1.5 min-h-64 w-full rounded-lg border border-border bg-slate-950 p-3 font-mono text-xs text-slate-100 outline-none focus:ring-2 focus:ring-primary/30" value={sourceCode} onChange={e=>setSourceCode(e.target.value)} spellCheck={false}/></label>
      {building&&<div className="mt-3 flex items-start gap-2 rounded-lg border border-primary/20 bg-primary/5 p-3 text-sm" role="status" aria-live="polite"><LoaderCircle className="mt-0.5 h-4 w-4 shrink-0 animate-spin text-primary"/><div><p className="font-medium">已提交给编译 Worker，正在编译并保存 JAR</p><p className="mt-1 text-xs text-muted-foreground">已等待 {Math.floor(buildElapsedSeconds/60)} 分 {buildElapsedSeconds%60} 秒。当前接口不提供实时 Maven 日志；若失败，错误详情会在提示中显示。</p></div></div>}
      <div className="mt-3 flex flex-wrap items-end justify-between gap-3"><div className="min-w-64 flex-1"><label className="text-xs font-medium text-muted-foreground" htmlFor="udf-build-runtime">编译目标 Flink 运行时</label><select id="udf-build-runtime" className="mt-1 h-9 w-full rounded-md border border-border bg-white px-2 text-sm" value={clusterId} onChange={e=>setClusterId(e.target.value)}><option value="">选择运行时版本</option>{runtimeList.map(item=><option key={item.id} value={item.id}>{item.clusterName??item.name??item.id} · Flink {item.flinkVersion??'版本未知'}</option>)}</select><p className="mt-1 text-xs text-muted-foreground">Worker 使用该运行时的 Flink Table API 和 Java 17 编译；平台依赖管理单独管理 Connector，不决定编译版本。构建只编译源码，不执行 UDF。</p></div><Button onClick={()=>void build()} disabled={building||!clusterId}>{building?'编译中…':<><Plus className="h-4 w-4"/>编译并保存</>}</Button></div>
    </section>
    <section className="rounded-xl border border-border bg-white p-5">
      <div className="flex items-center justify-between gap-3"><h2 className="text-lg font-semibold">UDF 资源列表</h2><Button size="sm" variant="secondary" onClick={startNewUdf}><Plus className="h-4 w-4"/>新建 UDF</Button></div><p className="mt-1 text-sm text-muted-foreground">每条记录是一个独立 UDF 版本；同名不同版本会分别显示。一个 Java 类可有多个 eval 重载。系统内置示例不可删除，可点击复制源码。</p>
      <div className="mt-4 space-y-2">{loading?<p className="text-sm text-muted-foreground">加载中…</p>:resources.length===0?<p className="rounded-lg border border-dashed border-border p-4 text-sm text-muted-foreground">还没有 UDF。点击“新建 UDF”编译并登记第一个版本。</p>:resources.map(item=><button key={item.id} onClick={()=>{setSelected(item);if(item.systemBuiltIn){setUdfName(`${item.udfName}_copy`);setUdfVersion('1.0.0');setClassName(item.className);setSourceCode(item.sourceCode);}}} className={`w-full rounded-lg border p-3 text-left ${selected?.id===item.id?'border-primary bg-primary/5':'border-border hover:bg-slate-50'}`}><div className="flex items-center justify-between"><span className="font-medium">{item.udfName} <span className="text-muted-foreground">:{item.udfVersion}</span></span><span className="flex items-center gap-2">{item.systemBuiltIn&&<span className="rounded-full bg-primary/10 px-2 py-0.5 text-[10px] font-medium text-primary">Learning · 内置不可删除 · 点击复制源码</span>}{!item.systemBuiltIn&&<span className="flex items-center gap-1 text-xs font-medium text-red-600 hover:text-red-700" title="删除此 UDF" onClick={e=>{e.stopPropagation();void remove(item);}}><Trash2 className="h-4 w-4"/>删除</span>}</span></div><p className="mt-1 truncate text-xs text-muted-foreground">{item.className} · {item.compatibleFlinkVersion}</p></button>)}</div>
      {selected&&<div className="mt-5 border-t border-border pt-4"><div className="flex items-center justify-between"><h3 className="font-medium">试运行函数</h3><Button size="sm" variant="ghost" onClick={()=>{void navigator.clipboard.writeText(`ADD JAR '${selected.jarStorageUri.replaceAll("'", "''")}';\nCREATE TEMPORARY FUNCTION ${selected.udfName} AS '${selected.className}';`);toast.success('已复制完整注册 SQL')}}><Copy className="h-4 w-4"/>复制注册 SQL</Button></div><p className="mt-1 text-xs text-muted-foreground">在编译目标运行时的 SQL Gateway 会话中加载此版本 JAR 并运行示例查询，不会创建正式作业。</p><code className="mt-2 block break-all rounded bg-slate-50 p-2 text-xs">ADD JAR '{selected.jarStorageUri}';<br/>CREATE TEMPORARY FUNCTION {selected.udfName} AS '{selected.className}';</code><div className="mt-3 flex justify-end"><Button size="sm" onClick={()=>void runPreview()} disabled={previewing||!clusterId}><Play className="h-4 w-4"/>{previewing?'运行中':'试运行'}</Button></div>{preview&&<div className="mt-3 overflow-hidden rounded-lg border border-border">{typeof preview==='string'?<pre className="max-h-56 overflow-auto bg-red-50 p-3 text-xs text-red-700">{preview}</pre>:<><div className="overflow-x-auto"><table className="min-w-full text-left text-xs"><thead className="bg-slate-50"><tr>{(preview.columns??[]).map((column,index)=><th key={`${column.name}-${index}`} className="px-3 py-2 font-medium">{column.name}<span className="ml-1 font-normal text-muted-foreground">{column.type}</span></th>)}</tr></thead><tbody>{(preview.data??[]).map((row,rowIndex)=><tr key={rowIndex} className="border-t border-border">{(preview.columns??[]).map((column,columnIndex)=><td key={`${column.name}-${columnIndex}`} className="px-3 py-2">{row[column.name]===null?'NULL':String(row[column.name]??'')}</td>)}</tr>)}</tbody></table></div>{(!preview.data?.length)&&<p className="p-3 text-xs text-muted-foreground">试运行成功，没有返回数据行。</p>}{preview.truncated&&<p className="border-t border-border p-2 text-xs text-muted-foreground">结果已按预览行数限制截断。</p>}</>}</div>}</div>}
    </section>
  </div>;
}
