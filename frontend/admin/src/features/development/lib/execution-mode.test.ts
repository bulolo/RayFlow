import { describe, expect, it } from 'vitest';
import { allowedSubmitTypes, defaultSubmitType, isK8sApplicationJob, isRuntimeAvailableForExecutionMode, normalizeSubmitType } from '@/features/development/lib/execution-mode';

describe('runtime execution mode compatibility', () => {
  it('only allows Kubernetes application clusters for k8s application mode', () => {
    expect(isRuntimeAvailableForExecutionMode({ clusterType: 'kubernetes', deploymentMode: 'application' }, 'k8s-application')).toBe(true);
    expect(isRuntimeAvailableForExecutionMode({ clusterType: 'standalone', deploymentMode: 'session' }, 'k8s-application')).toBe(false);
  });

  it('allows non-Kubernetes-application clusters for standalone mode', () => {
    expect(isRuntimeAvailableForExecutionMode({ clusterType: 'standalone', deploymentMode: 'session' }, 'standalone')).toBe(true);
    expect(isRuntimeAvailableForExecutionMode({ clusterType: 'kubernetes', deploymentMode: 'application' }, 'standalone')).toBe(false);
  });

  it('recognizes K8s application jobs from either normalized field', () => {
    expect(isK8sApplicationJob({ submitType: 'K8S_APPLICATION' })).toBe(true);
    expect(isK8sApplicationJob({ executionMode: 'k8s-application' })).toBe(true);
    expect(isK8sApplicationJob({ submitType: 'REST', executionMode: 'standalone' })).toBe(false);
  });

  it('derives submit channels from deployment mode and job type', () => {
    expect(allowedSubmitTypes('SQL', 'standalone')).toEqual(['REST', 'SQL_GATEWAY']);
    expect(allowedSubmitTypes('JAR', 'standalone')).toEqual(['REST']);
    expect(allowedSubmitTypes('SQL', 'k8s-application')).toEqual(['K8S_APPLICATION']);
    expect(allowedSubmitTypes('JAR', 'k8s-application')).toEqual(['K8S_APPLICATION']);
  });

  it('normalizes stale submit channels after changing deployment mode', () => {
    expect(normalizeSubmitType('SQL', 'standalone', 'K8S_APPLICATION')).toBe('SQL_GATEWAY');
    expect(normalizeSubmitType('SQL', 'standalone', 'SQL_GATEWAY')).toBe('SQL_GATEWAY');
    expect(normalizeSubmitType('JAR', 'standalone', 'SQL_GATEWAY')).toBe('REST');
    expect(normalizeSubmitType('JAR', 'k8s-application', 'REST')).toBe('K8S_APPLICATION');
  });

  it('defaults SQL standalone jobs to SQL Gateway', () => {
    expect(defaultSubmitType('SQL', 'standalone')).toBe('SQL_GATEWAY');
    expect(defaultSubmitType('JAR', 'standalone')).toBe('REST');
    expect(defaultSubmitType('SQL', 'k8s-application')).toBe('K8S_APPLICATION');
    expect(normalizeSubmitType('SQL', 'standalone')).toBe('SQL_GATEWAY');
  });
});
