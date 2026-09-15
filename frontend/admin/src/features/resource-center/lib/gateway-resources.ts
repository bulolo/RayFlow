import type { GatewayResourceRequest } from '@/shared/api';
import { validCpu, validMemoryAmount } from './runtime-memory';

export const gatewayResourceDefaults = {
  gatewayCpuRequest: 0.25, gatewayCpuLimit: 0.5,
  gatewayMemoryRequestMiB: 1024, gatewayMemoryLimitMiB: 1024, gatewayHeapMiB: 512,
};

export function gatewayResourceError(value: GatewayResourceRequest): string | undefined {
  const v = Object.fromEntries(Object.entries(gatewayResourceDefaults).map(([key, fallback]) => [key, value[key as keyof GatewayResourceRequest] ?? fallback])) as typeof gatewayResourceDefaults;
  if (Object.values(v).some((n) => !Number.isFinite(n))) return '资源配置必须是有效数字';
  if (!validCpu(v.gatewayCpuRequest) || !validCpu(v.gatewayCpuLimit)) return 'CPU 必须在 0.001～1024 核之间，最多 3 位小数';
  if (v.gatewayCpuRequest > v.gatewayCpuLimit) return 'CPU 请求不能大于上限';
  if (![v.gatewayMemoryRequestMiB, v.gatewayMemoryLimitMiB, v.gatewayHeapMiB].every((n) => validMemoryAmount(n, true))) return '内存与堆大小必须为正整数 MiB';
  if (v.gatewayMemoryRequestMiB < 256 || v.gatewayMemoryRequestMiB > v.gatewayMemoryLimitMiB || v.gatewayMemoryLimitMiB > 1048576) return '内存请求须 ≥ 256 MiB，且请求 ≤ 上限 ≤ 1048576 MiB';
  if (v.gatewayHeapMiB < 64 || v.gatewayHeapMiB > v.gatewayMemoryLimitMiB - 128) return 'JVM 堆至少 64 MiB，容器需为非堆内存预留至少 128 MiB';
}
