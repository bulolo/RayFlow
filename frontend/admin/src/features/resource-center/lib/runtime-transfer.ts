import type { FlinkRuntimeRequest, FlinkRuntimeResponse } from '@/shared/api';

const stringKeys = ['clusterName', 'clusterType', 'deploymentMode', 'description', 'address', 'gatewayAddress', 'flinkVersion', 'namespaceName', 'serviceAccount', 'image', 'imagePullPolicy', 'serviceExposureType', 'podTemplate', 'flinkConfig', 'defaultJobManagerMemory', 'defaultTaskManagerMemory', 'checkpointDir', 'savepointDir', 'jarBaseline'] as const;
const numberKeys = ['defaultParallelism', 'defaultJobManagerCpu', 'defaultTaskManagerCpu', 'defaultTaskSlots', 'maxTaskManagers', 'gatewayCpuRequest', 'gatewayCpuLimit', 'gatewayMemoryRequestMiB', 'gatewayMemoryLimitMiB', 'gatewayHeapMiB'] as const;
export const runtimeFileLimit = 1024 * 1024;

/** Never transfer IDs, tenant/scope, discovered Kubernetes addresses or status. */
function configuration(value: Record<string, unknown>): FlinkRuntimeRequest {
  const result: Record<string, unknown> = {};
  for (const key of stringKeys) {
    if (value[key] == null) continue;
    if (typeof value[key] !== 'string') throw new Error(`${key} 必须为文本`);
    result[key] = value[key];
  }
  for (const key of numberKeys) {
    if (value[key] == null) continue;
    if (typeof value[key] !== 'number' || !Number.isFinite(value[key])) throw new Error(`${key} 必须为有效数字`);
    result[key] = value[key];
  }
  if (value.gatewayAutoStart != null) {
    if (typeof value.gatewayAutoStart !== 'boolean') throw new Error('gatewayAutoStart 必须为布尔值');
    result.gatewayAutoStart = value.gatewayAutoStart;
  }
  if (typeof result.clusterName !== 'string' || !result.clusterName.trim()) throw new Error('缺少运行时名称');
  if (!['standalone', 'kubernetes'].includes(String(result.clusterType))) throw new Error('不支持的运行时类型');
  if (!['session', 'application'].includes(String(result.deploymentMode))) throw new Error('不支持的部署模式');
  if (result.clusterType === 'standalone' && result.deploymentMode !== 'session') throw new Error('Standalone 仅支持 Session 模式');
  if (result.clusterType === 'kubernetes') { delete result.address; delete result.gatewayAddress; }
  if (result.clusterType !== 'kubernetes' || result.deploymentMode !== 'session') delete result.maxTaskManagers;
  return result as unknown as FlinkRuntimeRequest;
}

function addressWithoutCredentials(value?: string): string | undefined {
  if (!value) return undefined;
  try {
    const url = new URL(value);
    if (!['http:', 'https:'].includes(url.protocol)) return undefined;
    url.username = ''; url.password = ''; url.search = ''; url.hash = '';
    return url.toString();
  } catch { return undefined; }
}

function kubeConfigForTransfer(value: unknown): string | undefined {
  if (value == null) return undefined;
  if (typeof value !== 'string') throw new Error('Kube Config 必须为文本');
  const normalized = value.trim();
  if (!normalized) return undefined;
  if (normalized === '********' || normalized.startsWith('enc:')) {
    throw new Error('不能传输脱敏或加密的 Kube Config，请重新导出');
  }
  return value;
}

function checkFileSize(text: string) {
  if (new TextEncoder().encode(text).length > runtimeFileLimit) throw new Error('配置文件不能超过 1 MiB');
}

export function exportRuntime(runtime: FlinkRuntimeResponse, includePodTemplate = false, kubeConfig?: string): string {
  const config = configuration({ ...runtime, deploymentMode: runtime.deploymentMode ?? (runtime.clusterType === 'kubernetes' ? 'application' : 'session') });
  config.address = addressWithoutCredentials(config.address);
  config.gatewayAddress = addressWithoutCredentials(config.gatewayAddress);
  if (!includePodTemplate) delete config.podTemplate;
  if (config.clusterType === 'kubernetes') config.kubeConfigRef = kubeConfigForTransfer(kubeConfig);
  const contents = JSON.stringify({ format: 'rayflow-flink-runtime', version: 1,
    notice: config.kubeConfigRef ? '包含保存的 Kube Config，可能含访问凭据，请妥善保管；文件路径引用不包含路径指向的文件内容。' : '不包含 kubeconfig、租户、运行状态和 Kubernetes 自动发现地址。导入后请核对凭据、存储路径、节点及 Secret 引用。',
    config }, null, 2);
  checkFileSize(contents);
  return contents;
}

export function importRuntime(text: string, existingNames: string[]): FlinkRuntimeRequest {
  checkFileSize(text);
  let document: unknown;
  try { document = JSON.parse(text.replace(/^\uFEFF/, '')); } catch { throw new Error('不是有效的 JSON 配置文件'); }
  if (!document || typeof document !== 'object' || Array.isArray(document)) throw new Error('配置文件格式错误');
  const d = document as Record<string, unknown>;
  if (d.format !== 'rayflow-flink-runtime' || d.version !== 1) throw new Error('不支持的运行时配置格式或版本');
  if (!d.config || typeof d.config !== 'object' || Array.isArray(d.config)) throw new Error('缺少运行时配置');
  const config = configuration(d.config as Record<string, unknown>);
  const kubeConfig = (d.config as Record<string, unknown>).kubeConfigRef;
  if (config.clusterType === 'kubernetes' && kubeConfig != null) {
    config.kubeConfigRef = kubeConfigForTransfer(kubeConfig);
  }
  const names = new Set(existingNames.map(name => name.trim()));
  const original = config.clusterName.trim().slice(0, 128);
  let name = original;
  for (let index = 1; names.has(name); index++) name = `${original.slice(0, 110)}-副本${index}`;
  return { ...config, clusterName: name };
}
