'use client';

import { Button, Field, Modal, SelectField } from '@/components/ui';
import { codeMirrorChinesePhrases } from '@/components/ui/codemirror-localization';
import { floatingSearch } from '@/components/ui/codemirror-search';
import { GatewayResourceFields } from '@/features/resource-center/components/gateway-resource-fields';
import { MemoryInput } from '@/features/resource-center/components/memory-input';
import { extractVersionFromImageTag } from '@/features/resource-center/lib/resource-center-forms';
import { memoryInMiB, validCpu, validMemoryMiB } from '@/features/resource-center/lib/runtime-memory';
import { cn } from '@/lib/utils';
import { type FlinkRuntimeRequest } from '@/shared/api';
import { yaml } from '@codemirror/lang-yaml';
import { EditorView } from '@codemirror/view';
import CodeMirror from '@uiw/react-codemirror';
import { useState } from 'react';
import { RuntimeFlinkConfigEditor } from '../components/runtime-flink-config-editor';
import { runtimeFlinkConfigError } from '../lib/runtime-flink-config';

const yamlEditorTheme = EditorView.theme({
  '&': {
    fontSize: '12px',
  },
  '.cm-editor': {
    height: '100%',
  },
  '.cm-scroller': {
    fontFamily: 'var(--font-mono), ui-monospace, SFMono-Regular, Menlo, monospace',
    lineHeight: '1.55',
  },
  '.cm-content': {
    padding: '10px 0',
  },
  '.cm-line': {
    padding: '0 12px',
  },
});

const k8sPodTemplateExample = `apiVersion: v1
kind: Pod
metadata:
  name: pod-template
spec:
  containers:
    - name: flink-main-container`;

function trimLeadingBlankLines(value: string) {
  return value.replace(/^(?:[ \t]*\r?\n)+/, '');
}

export function FlinkRuntimeFormModal({
  notice,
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
  form: FlinkRuntimeRequest;
  onFormChange: (form: FlinkRuntimeRequest) => void;
  onOpenChange: (open: boolean) => void;
  onSubmit: () => void;
  open: boolean;
  submitLabel: string;
  title: string;
  notice?: string;
}) {
  const isKubernetes = form.clusterType === 'kubernetes';
  const [invalidAdvancedDraft, setInvalidAdvancedDraft] = useState(false);
  const advancedConfigError = isKubernetes ? runtimeFlinkConfigError(form.flinkConfig) : undefined;
  const invalidCpu =
    isKubernetes && (!validCpu(form.defaultJobManagerCpu) || !validCpu(form.defaultTaskManagerCpu));
  const invalidMaxTms =
    isKubernetes &&
    form.deploymentMode === 'session' &&
    form.maxTaskManagers != null &&
    (!Number.isInteger(form.maxTaskManagers) ||
      form.maxTaskManagers < 1 ||
      form.maxTaskManagers > 1024 ||
      !Number.isInteger(form.defaultTaskSlots ?? 1) ||
      (form.defaultTaskSlots ?? 1) < 1 ||
      (form.defaultTaskSlots ?? 1) > 1024);
  const canSubmit = Boolean(
    form.clusterName.trim() &&
      (isKubernetes
        ? form.namespaceName?.trim() && form.image?.trim()
        : form.address?.trim() && form.gatewayAddress?.trim()),
  );
  const [k8sConfigTab, setK8sConfigTab] = useState<'kubeConfig' | 'podTemplate'>('kubeConfig');
  return (
    <Modal
      size="xl"
      disabled={disabled}
      submitDisabled={
        disabled ||
        (isKubernetes && invalidAdvancedDraft) ||
        Boolean(advancedConfigError) ||
        !canSubmit ||
        invalidCpu ||
        invalidMaxTms ||
        (isKubernetes &&
          (!validMemoryMiB(memoryInMiB(form.defaultJobManagerMemory)) ||
            !validMemoryMiB(memoryInMiB(form.defaultTaskManagerMemory))))
      }
      onOpenChange={onOpenChange}
      open={open}
      submitLabel={submitLabel}
      title={title}
      onSubmit={onSubmit}
    >
      <div className="grid gap-4 md:grid-cols-2">
        {notice ? (
          <p className="md:col-span-2 rounded-lg bg-amber-50 p-3 text-xs text-amber-800">{notice}</p>
        ) : null}
        {invalidCpu ? (
          <p role="alert" className="md:col-span-2 text-xs text-rose-600">
            JM / TM CPU 必须在 0.001～1024 核之间，最多 3 位小数
          </p>
        ) : null}
        {isKubernetes && form.deploymentMode === 'session' ? (
          <div className="md:col-span-2 border-b border-border-subtle pb-3">
            <h3 className="text-sm font-semibold text-slate-900">Session 基础配置</h3>
            <p className="mt-1 text-xs text-muted-foreground">
              配置共享 Flink 集群。REST 提交不需要 SQL Gateway，可选 Gateway 配置位于下方独立区域。
            </p>
          </div>
        ) : null}
        <Field
          label="名称"
          value={form.clusterName}
          onChange={(event) => onFormChange({ ...form, clusterName: event.target.value })}
          placeholder="flink-dev"
          required
          error={open && !form.clusterName.trim() ? '请输入运行时名称' : undefined}
        />
        <SelectField
          label="部署模式"
          value={isKubernetes ? `kubernetes-${form.deploymentMode ?? 'application'}` : 'standalone'}
          onValueChange={(selection) => {
            const value = selection === 'standalone' ? 'standalone' : 'kubernetes';
            const deploymentMode = selection === 'kubernetes-application' ? 'application' : 'session';
            onFormChange({
              ...form,
              address: value === 'kubernetes' ? '' : form.address,
              clusterType: value,
              deploymentMode,
              gatewayAddress: value === 'kubernetes' ? '' : form.gatewayAddress,
              jarBaseline:
                value === 'kubernetes'
                  ? 'UNKNOWN'
                  : form.jarBaseline === 'UNKNOWN'
                    ? 'RUNTIME_MANAGED'
                    : form.jarBaseline,
              checkpointDir: value === 'kubernetes' ? form.checkpointDir : undefined,
              savepointDir: value === 'kubernetes' ? form.savepointDir : undefined,
              serviceExposureType:
                value === 'kubernetes'
                  ? deploymentMode === 'session'
                    ? 'NODE_PORT'
                    : 'CLUSTER_IP'
                  : undefined,
            });
          }}
          options={[
            { label: 'Standalone Session', value: 'standalone' },
            { label: 'Kubernetes Application', value: 'kubernetes-application' },
            { label: 'Kubernetes Session', value: 'kubernetes-session' },
          ]}
          required
        />
        <div className="md:col-span-2">
          <Field
            label="描述"
            value={form.description ?? ''}
            onChange={(event) => onFormChange({ ...form, description: event.target.value })}
            placeholder="Flink 运行时说明"
          />
        </div>
        {isKubernetes && form.deploymentMode === 'session' ? (
          <div className="md:col-span-2">
            <SelectField
              label="Session 依赖处理方式"
              value={form.jarBaseline ?? 'UNKNOWN'}
              onValueChange={(value) => onFormChange({ ...form, jarBaseline: value })}
              options={[
                { label: '作业级：随作业提交依赖', value: 'UNKNOWN' },
                { label: '运行时级：镜像已提供全部作业依赖', value: 'RUNTIME_MANAGED' },
              ]}
            />
          </div>
        ) : null}
        {!isKubernetes ? (
          <>
            <Field
              label="REST 地址"
              value={form.address ?? ''}
              onChange={(event) => onFormChange({ ...form, address: event.target.value })}
              placeholder="http://flink-jobmanager:8081"
              required
              error={open && !form.address?.trim() ? '请输入 REST 地址' : undefined}
            />
            <Field
              label="SQL Gateway"
              value={form.gatewayAddress ?? ''}
              onChange={(event) => onFormChange({ ...form, gatewayAddress: event.target.value })}
              placeholder="http://flink-sql-gateway:8083"
              required
              error={open && !form.gatewayAddress?.trim() ? '请输入 SQL Gateway 地址' : undefined}
            />
            <div className="md:col-span-2">
              <SelectField
                label="Standalone 依赖处理方式"
                value={form.jarBaseline ?? 'UNKNOWN'}
                onValueChange={(value) => onFormChange({ ...form, jarBaseline: value })}
                options={[
                  { label: '运行时级：Standalone 已提供作业依赖', value: 'RUNTIME_MANAGED' },
                  { label: '作业级：随作业提交依赖', value: 'UNKNOWN' },
                ]}
              />
              <div className="mt-2 space-y-3 rounded-lg border border-sky-200 bg-sky-50/70 px-3 py-3 text-[11px] leading-5 text-sky-950">
                <div>
                  <div className="font-bold">如何选择</div>
                  <div>
                    Standalone 运行时已提供 Paimon、Paimon
                    Action、CDC、Kafka、数据库驱动和作业需要的公共依赖：选择“运行时级”。尚未安装或不确定：选择“作业级”。
                  </div>
                  <div className="text-sky-800">该字段只记录安装状态，不会复制文件。</div>
                </div>

                {form.jarBaseline === 'RUNTIME_MANAGED' ? (
                  <div className="border-t border-sky-200 pt-2">
                    <div className="font-bold">1. 运行时自行处理依赖</div>
                    <div>
                      确认 Paimon、Paimon Action、CDC、Kafka、数据库驱动，以及需要全局提供的 UDF 或业务 SDK
                      已在 SQL Gateway（如独立部署）、JM 和全部 TM 上可用。
                    </div>
                  </div>
                ) : (
                  <div className="border-t border-sky-200 pt-2">
                    <div className="font-bold">1. 作业随提交依赖</div>
                    <div>
                      RayFlow 会按作业中选择的“附加 JAR 依赖”随作业提交；适合未统一安装 Standalone
                      全局依赖，或暂不确定运行时依赖状态的场景。
                    </div>
                  </div>
                )}

                <div className="border-t border-sky-200 pt-2">
                  <div className="font-bold">2. 启用 S3 Plugin（使用 S3 时）</div>
                  <div>
                    Flink 将未启用的可选组件放在 <code>&lt;FLINK_HOME&gt;/opt/</code>
                    。统一在每台节点创建插件目录，并把 S3 Plugin 链接进去：
                  </div>
                  <code className="mt-1 block break-all rounded bg-white/70 px-2 py-1">
                    rm -rf &lt;FLINK_HOME&gt;/plugins/s3-fs-hadoop &amp;&amp; mkdir -p
                    &lt;FLINK_HOME&gt;/plugins/s3-fs-hadoop &amp;&amp; ln -sf
                    &lt;FLINK_HOME&gt;/opt/flink-s3-fs-hadoop-*.jar &lt;FLINK_HOME&gt;/plugins/s3-fs-hadoop/
                  </code>
                </div>

                <div className="border-t border-sky-200 pt-2 text-sky-800">
                  最后重建 Docker 容器，或重启裸机上的 SQL Gateway、JM 和全部 TM。作业专属 UDF、业务 SDK
                  和未纳入运行时级目录的其他依赖仍按作业选择。
                </div>
                <div className="border-t border-sky-200 pt-2 text-sky-800">
                  Checkpoint / Savepoint 默认目录属于 Standalone 的 Flink 配置；请在 flink-conf.yaml
                  中配置并重启 JM、TM 和 SQL Gateway。
                </div>
              </div>
            </div>
          </>
        ) : (
          <SelectField
            label="K8S 服务对外类型"
            value={form.serviceExposureType ?? 'CLUSTER_IP'}
            onValueChange={(value) => onFormChange({ ...form, serviceExposureType: value })}
            options={[
              { label: 'ClusterIP', value: 'CLUSTER_IP' },
              { label: 'NodePort', value: 'NODE_PORT' },
              { label: 'LoadBalancer', value: 'LOAD_BALANCER' },
            ]}
            required
          />
        )}
        <Field
          label="默认并行度"
          type="number"
          value={form.defaultParallelism ? String(form.defaultParallelism) : ''}
          onChange={(event) =>
            onFormChange({ ...form, defaultParallelism: Number(event.target.value) || undefined })
          }
          placeholder="1"
        />
        {isKubernetes ? (
          <>
            <Field
              label="Namespace"
              value={form.namespaceName ?? ''}
              onChange={(event) => onFormChange({ ...form, namespaceName: event.target.value })}
              placeholder="default"
              required
              error={open && !form.namespaceName?.trim() ? '请输入 Namespace' : undefined}
            />
            <Field
              label="ServiceAccount"
              value={form.serviceAccount ?? ''}
              onChange={(event) => onFormChange({ ...form, serviceAccount: event.target.value })}
              placeholder="flink"
            />
            <div>
              <Field
                label="镜像"
                value={form.image ?? ''}
                onChange={(event) => onFormChange({ ...form, image: event.target.value })}
                placeholder="flink:2.2.1"
                required
                error={open && !form.image?.trim() ? '请输入镜像' : undefined}
              />
              {(() => {
                const ver = extractVersionFromImageTag(form.image);
                return (
                  <p className="mt-1 text-[11px] text-muted-foreground">
                    Flink 版本：
                    <span className={ver ? 'font-medium text-slate-700' : 'italic'}>
                      {ver ?? '无法从 tag 识别，将默认 2.2.1'}
                    </span>
                  </p>
                );
              })()}
            </div>
            <SelectField
              label="拉取策略"
              value={form.imagePullPolicy ?? 'IfNotPresent'}
              onValueChange={(value) => onFormChange({ ...form, imagePullPolicy: value })}
              options={[
                { label: 'IfNotPresent', value: 'IfNotPresent' },
                { label: 'Always', value: 'Always' },
                { label: 'Never', value: 'Never' },
              ]}
            />
            <div className="md:col-span-2 rounded-xl border border-border-subtle bg-slate-50/70 p-3">
              <div className="mb-3">
                <div className="text-sm font-semibold text-slate-800">
                  {form.deploymentMode === 'session' ? 'Session 计算资源 · JM / TM' : '默认资源规格'}
                </div>
                <p className="mt-1 text-[11px] leading-5 text-muted-foreground">
                  {form.deploymentMode === 'session'
                    ? 'Kubernetes Session 的共享集群规格；作业只设置并行度，不覆盖 JM / TM 资源。'
                    : 'Kubernetes Application 作业默认继承这里的规格；作业配置内可按需覆盖。'}
                </p>
              </div>
              <div className="grid gap-3 md:grid-cols-5">
                <Field
                  label="JM CPU（核）"
                  type="number"
                  step="0.001"
                  value={form.defaultJobManagerCpu ? String(form.defaultJobManagerCpu) : ''}
                  onChange={(event) =>
                    onFormChange({ ...form, defaultJobManagerCpu: Number(event.target.value) || undefined })
                  }
                  placeholder="1"
                />
                <MemoryInput
                  label="JM 内存"
                  kind="quantity"
                  value={form.defaultJobManagerMemory}
                  onChange={(value) => onFormChange({ ...form, defaultJobManagerMemory: value })}
                />
                <Field
                  label="TM CPU（核）"
                  type="number"
                  step="0.001"
                  value={form.defaultTaskManagerCpu ? String(form.defaultTaskManagerCpu) : ''}
                  onChange={(event) =>
                    onFormChange({ ...form, defaultTaskManagerCpu: Number(event.target.value) || undefined })
                  }
                  placeholder="1"
                />
                <MemoryInput
                  label="TM 内存"
                  kind="quantity"
                  value={form.defaultTaskManagerMemory}
                  onChange={(value) => onFormChange({ ...form, defaultTaskManagerMemory: value })}
                />
                <Field
                  label="TM Slots"
                  type="number"
                  value={form.defaultTaskSlots ? String(form.defaultTaskSlots) : ''}
                  onChange={(event) =>
                    onFormChange({ ...form, defaultTaskSlots: Number(event.target.value) || undefined })
                  }
                  placeholder="1"
                />
              </div>
              {form.deploymentMode === 'session' ? (
                <div className="mt-3 space-y-2">
                  <Field
                    label="最大 TaskManager 数量"
                    type="number"
                    min="1"
                    max="1024"
                    step="1"
                    placeholder="留空不限制"
                    value={form.maxTaskManagers ?? ''}
                    onChange={(event) =>
                      onFormChange({
                        ...form,
                        maxTaskManagers: event.target.value === '' ? null : Number(event.target.value),
                      })
                    }
                  />
                  {invalidMaxTms ? (
                    <p role="alert" className="text-xs text-rose-600">
                      最大 TM 数量和每个 TM Slots 必须为 1～1024 的整数
                    </p>
                  ) : form.maxTaskManagers != null ? (
                    <div className="space-y-1 text-xs text-muted-foreground">
                      <p>
                        TM 总资源上限：
                        {Number((form.maxTaskManagers * (form.defaultTaskManagerCpu ?? 1)).toFixed(3))} 核 /{' '}
                        {validMemoryMiB(memoryInMiB(form.defaultTaskManagerMemory || '1024Mi'))
                          ? (Number(memoryInMiB(form.defaultTaskManagerMemory || '1024Mi')) *
                              form.maxTaskManagers) /
                            1024
                          : '—'}{' '}
                        GiB（不含 JM、Gateway）
                      </p>
                      <p>
                        总任务槽上限：{form.maxTaskManagers * (form.defaultTaskSlots ?? 1)}（
                        {form.maxTaskManagers} 个 TM × 每个 {form.defaultTaskSlots ?? 1} Slots）
                      </p>
                    </div>
                  ) : null}
                  <p className="text-xs text-muted-foreground">
                    限制此 Session 可启动的 TaskManager 数量。留空表示不限制，修改后重启 Session 生效。
                  </p>
                </div>
              ) : null}
            </div>
            <div className="md:col-span-2">
              <RuntimeFlinkConfigEditor
                value={form.flinkConfig ?? '{}'}
                onChange={(flinkConfig) => onFormChange({ ...form, flinkConfig })}
                onValidationChange={setInvalidAdvancedDraft}
                description={
                  <>
                    {form.deploymentMode === 'session'
                      ? '共享 Session 启动时生效；修改前需停止 Session，保存后重新启动。'
                      : '作为新部署 Application 作业的默认配置，作业同名配置优先；已有作业需重新部署。'}
                    JM/TM 总内存、CPU、Slots 和存储目录请使用对应字段。内存分项须与最终 JM
                    总内存匹配。请勿填写明文密码或密钥。
                  </>
                }
              />
            </div>
            <div className="md:col-span-2">
              <h3 className="mb-3 text-sm font-semibold text-slate-800">状态存储</h3>
              <Field
                label="作业 Checkpoint 根路径"
                value={form.checkpointDir ?? ''}
                onChange={(event) => onFormChange({ ...form, checkpointDir: event.target.value })}
                placeholder="s3://rayflow-artifacts/checkpoints"
              />
              <p className="mt-1 text-[11px] leading-5 text-muted-foreground">
                {form.deploymentMode === 'session'
                  ? 'Kubernetes Session 的共享 Checkpoint 默认根目录，请使用持久存储；不自动启用 HA。'
                  : 'Kubernetes Application 作业会在该根路径下追加作业目录；作业级 flinkConfig 显式配置时优先使用作业配置。'}
              </p>
            </div>
            <div className="md:col-span-2">
              <Field
                label="作业 Savepoint 根路径"
                value={form.savepointDir ?? ''}
                onChange={(event) => onFormChange({ ...form, savepointDir: event.target.value })}
                placeholder="s3://rayflow-artifacts/savepoints"
              />
              <p className="mt-1 text-[11px] leading-5 text-muted-foreground">
                {form.deploymentMode === 'session'
                  ? 'Kubernetes Session 的共享 Savepoint 默认目录；触发时可指定目标目录。'
                  : 'Kubernetes Application 作业会在该根路径下追加作业目录；触发 Savepoint 时手动填写的目标目录仍会覆盖默认值。'}
              </p>
            </div>
            <div className="md:col-span-2">
              <h3 className="mb-3 text-sm font-semibold text-slate-800">Kubernetes 连接与 Pod 模板</h3>
              <div className="mb-2 flex rounded-lg border border-border bg-slate-50 p-0.5">
                {[
                  { label: 'Kube Config', value: 'kubeConfig' },
                  { label: 'Pod Template', value: 'podTemplate' },
                ].map((item) => (
                  <button
                    key={item.value}
                    type="button"
                    onClick={() => setK8sConfigTab(item.value as 'kubeConfig' | 'podTemplate')}
                    className={cn(
                      'h-8 rounded-md px-3 text-xs font-bold transition',
                      k8sConfigTab === item.value
                        ? 'bg-white text-slate-900 shadow-sm'
                        : 'text-muted-foreground hover:text-slate-700',
                    )}
                  >
                    {item.label}
                  </button>
                ))}
              </div>
              {k8sConfigTab === 'kubeConfig' ? (
                <label className="block">
                  <span className="mb-1.5 block text-[10px] font-bold uppercase tracking-wider text-muted-foreground">
                    Kube Config
                  </span>
                  <CodeMirror
                    className="h-64 overflow-hidden rounded-lg border border-border bg-white text-xs outline-none transition focus-within:border-primary/40 focus-within:ring-2 focus-within:ring-primary/10"
                    value={form.kubeConfigRef ?? ''}
                    height="16rem"
                    basicSetup={{
                      bracketMatching: true,
                      closeBrackets: true,
                      foldGutter: true,
                      highlightActiveLine: true,
                      highlightActiveLineGutter: true,
                      lineNumbers: true,
                    }}
                    extensions={[codeMirrorChinesePhrases, floatingSearch, yaml(), yamlEditorTheme]}
                    placeholder="留空使用容器 /root/.kube/config；也可以填写 kubeconfig 路径或粘贴 kubeconfig 内容"
                    onChange={(value) =>
                      onFormChange({ ...form, kubeConfigRef: trimLeadingBlankLines(value) })
                    }
                  />
                </label>
              ) : (
                <div className="block">
                  <div className="mb-1.5 flex items-center justify-between gap-3">
                    <span className="block text-[10px] font-bold uppercase tracking-wider text-muted-foreground">
                      Kubernetes Pod 模板
                    </span>
                    <Button
                      type="button"
                      size="sm"
                      variant="secondary"
                      className="h-7 px-2 text-[11px]"
                      onClick={() => onFormChange({ ...form, podTemplate: k8sPodTemplateExample })}
                    >
                      生成模板
                    </Button>
                  </div>
                  <CodeMirror
                    className="h-64 overflow-hidden rounded-lg border border-border bg-white text-xs outline-none transition focus-within:border-primary/40 focus-within:ring-2 focus-within:ring-primary/10"
                    value={form.podTemplate ?? ''}
                    height="16rem"
                    basicSetup={{
                      bracketMatching: true,
                      closeBrackets: true,
                      foldGutter: true,
                      highlightActiveLine: true,
                      highlightActiveLineGutter: true,
                      lineNumbers: true,
                    }}
                    extensions={[codeMirrorChinesePhrases, floatingSearch, yaml(), yamlEditorTheme]}
                    placeholder="apiVersion: v1&#10;kind: Pod&#10;metadata:&#10;  name: pod-template"
                    onChange={(value) => onFormChange({ ...form, podTemplate: trimLeadingBlankLines(value) })}
                  />
                  <div className="mt-2 rounded-lg border border-sky-200 bg-sky-50/70 px-3 py-2 text-[11px] leading-5 text-sky-900">
                    <div className="font-bold">模板填写指南</div>
                    <div className="mt-1">
                      生成模板只提供最小结构；扩展配置时请围绕 <code>flink-main-container</code> 补充。
                    </div>
                    <div>适合填写：节点调度、污点容忍、亲和性、镜像密钥、挂载卷、环境变量、标签和注解。</div>
                    <div>
                      不要填写：镜像、镜像拉取策略、CPU/内存资源规格；这些分别由运行时字段和作业运行资源统一管理。
                    </div>
                  </div>
                </div>
              )}
            </div>
          </>
        ) : null}
        {isKubernetes && form.deploymentMode === 'session' ? (
          <section
            aria-label="SQL Gateway 可选配置"
            className="md:col-span-2 space-y-4 rounded-xl border border-sky-200 bg-sky-50/40 p-4"
          >
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div>
                <h3 className="text-sm font-semibold text-slate-900">
                  SQL Gateway{' '}
                  <span className="ml-1 text-xs font-normal text-muted-foreground">可选 · 独立 Pod</span>
                </h3>
                <p className="mt-1 text-xs text-muted-foreground">
                  以下资源仅用于 Gateway，不计入上方 JM / TM 配置。
                </p>
              </div>
              <label className="flex cursor-pointer items-center gap-2 rounded-lg border border-sky-200 bg-white px-3 py-2 text-sm text-slate-700">
                <input
                  type="checkbox"
                  checked={form.gatewayAutoStart ?? true}
                  onChange={(event) => onFormChange({ ...form, gatewayAutoStart: event.target.checked })}
                />
                随 Session 启动
              </label>
            </div>
            {(form.gatewayAutoStart ?? true) ? (
              <div className="rounded-lg border border-sky-100 bg-white p-3">
                <GatewayResourceFields
                  value={form}
                  onChange={(value) => onFormChange({ ...form, ...value })}
                />
              </div>
            ) : (
              <p className="text-xs text-muted-foreground">
                不随 Session 部署 Gateway。只使用 REST 时无需填写；以后仍可在“更多”中独立启动和配置。
              </p>
            )}
            <p className="border-t border-sky-100 pt-3 text-xs leading-5 text-muted-foreground">
              保存不会立即启停 Gateway。日常维护使用“更多 → Gateway 资源配置 / 启动 / 关闭”，不需要停止
              Session。
            </p>
          </section>
        ) : null}
      </div>
    </Modal>
  );
}
