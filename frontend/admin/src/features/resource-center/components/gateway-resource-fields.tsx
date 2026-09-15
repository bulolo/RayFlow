import { Field } from '@/components/ui';
import type { GatewayResourceRequest } from '@/shared/api';
import { MemoryInput } from './memory-input';
import { gatewayResourceDefaults, gatewayResourceError } from '../lib/gateway-resources';

export function GatewayResourceFields({ value, onChange }: { value: GatewayResourceRequest; onChange: (value: GatewayResourceRequest) => void }) {
  const fields = [
    ['gatewayCpuRequest', 'CPU 请求（核）'], ['gatewayCpuLimit', 'CPU 上限（核）'],
    ['gatewayMemoryRequestMiB', '内存请求'], ['gatewayMemoryLimitMiB', '内存上限'],
    ['gatewayHeapMiB', 'JVM 堆上限'],
  ] as const;
  return <div className="grid gap-3 md:grid-cols-2">
    {fields.map(([key, label]) => key.includes('Cpu') ? <Field key={key} label={label} type="number" step="0.001"
      value={value[key] ?? gatewayResourceDefaults[key]}
      onChange={(event) => onChange({ ...value, [key]: event.target.value === '' ? undefined : Number(event.target.value) })} />
      : <MemoryInput key={key} label={label} kind="mib" value={value[key]} defaultMiB={gatewayResourceDefaults[key]}
        onChange={(amount) => onChange({ ...value, [key]: amount })} />)}
    <p className="md:col-span-2 text-xs text-muted-foreground">镜像、调度和 extra-jars 挂载继承 Session。非堆内存预留仅为最低校验，复杂 SQL 需按实际负载增加。</p>
    {gatewayResourceError(value) ? <p role="alert" className="md:col-span-2 text-xs text-rose-600">{gatewayResourceError(value)}</p> : null}
  </div>;
}
