import { expect, it } from 'vitest';
import { gatewayResourceError } from '../lib/gateway-resources';

it('accepts legacy defaults and valid small resources', () => {
  expect(gatewayResourceError({})).toBeUndefined();
  expect(gatewayResourceError({ gatewayCpuRequest: 0.1, gatewayCpuLimit: 0.25, gatewayMemoryRequestMiB: 512, gatewayMemoryLimitMiB: 768, gatewayHeapMiB: 256 })).toBeUndefined();
});
it('rejects invalid CPU, memory, fractional MiB and oversized heaps', () => {
  for (const value of [{ gatewayCpuRequest: 0.1234 }, { gatewayCpuLimit: 1.0001 }, { gatewayCpuRequest: 2 }, { gatewayCpuRequest: NaN }, { gatewayMemoryRequestMiB: 2048 }, { gatewayHeapMiB: 1024 }, { gatewayHeapMiB: 128.5 }]) {
    expect(gatewayResourceError(value)).toBeTruthy();
  }
});
