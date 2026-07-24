import { describe, expect, it } from 'vitest';
import { getFlinkUiUrl } from '@/shared/domain/flink-ui';

describe('getFlinkUiUrl', () => {
  it('uses the authenticated RayFlow proxy for Kubernetes Application jobs', () => {
    expect(getFlinkUiUrl('', {
      id: 4,
      executionMode: 'k8s-application',
      flinkJobId: '6b3d6d2a7f3c8f8a1f49a3d4c2b1e0aa',
      k8sDeploymentName: 'orders-j4-e12',
      status: 'RUNNING',
    })).toBe('/api/flink/jobs/4/ui/#/job/running/6b3d6d2a7f3c8f8a1f49a3d4c2b1e0aa/overview');
  });

  it('uses the RayFlow proxy for session runtimes too', () => {
    expect(getFlinkUiUrl('http://flink:8081/', {
      id: 4,
      executionMode: 'standalone-session',
      flinkJobId: 'abc',
      status: 'RUNNING',
    })).toBe('/api/flink/jobs/4/ui/#/job/running/abc/overview');
  });

  it('keeps a direct fallback when no RayFlow job id is available', () => {
    expect(getFlinkUiUrl('http://flink:8081/', {
      executionMode: 'standalone-session',
      flinkJobId: 'abc',
      status: 'RUNNING',
    })).toBe('http://flink:8081/#/job/running/abc/overview');
  });
});
