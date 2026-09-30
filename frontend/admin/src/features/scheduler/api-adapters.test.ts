import { describe, expect, it } from 'vitest';
import { toVersionSnapshot, toAtomicJob, toNode } from '@/features/scheduler/api-adapters';

describe('toVersionSnapshot', () => {
  it('keeps the backend version id and restores the complete designer definition', () => {
    const snapshot = toVersionSnapshot({
      id: 31,
      versionName: 'V3',
      snapshotJson: JSON.stringify({
        nodes: [{
          nodeKey: 'node_a',
          jobId: 20,
          maxRetries: 2,
          executionEnabled: false,
          positionX: 120,
          positionY: 80,
        }],
        edges: [],
        variables: [{ variableKey: 'biz_date', variableValue: '2026-09-01' }],
      }),
    });

    expect(snapshot.id).toBe(31);
    expect(snapshot.version).toBe('V3');
    expect(snapshot.nodes[0]).toMatchObject({
      id: 'node_a',
      jobId: 20,
      maxRetries: 2,
      executionEnabled: false,
      x: 120,
      y: 80,
    });
    expect(snapshot.variables).toEqual([{ key: 'biz_date', value: '2026-09-01' }]);
  });

  it('restores workflow alert settings from the published snapshot', () => {
    const snapshot = toVersionSnapshot({
      id: 32,
      snapshotJson: JSON.stringify({
        workflow: {
          workflowName: 'sales-workflow',
          alertChannelId: 7,
          alertRule: 'FAILED,CANCELED',
        },
        nodes: [],
        edges: [],
        variables: [],
      }),
    });

    expect(snapshot.workflowConfig).toMatchObject({
      name: 'sales-workflow',
      alertChannelId: 7,
      alertRule: 'FAILED,CANCELED',
    });
  });
});


describe('scheduler runtime mode', () => {
  it('preserves batch and streaming modes when loading nodes and jobs', () => {
    for (const mode of ['BATCH', 'STREAMING']) {
      expect(toAtomicJob({ id: 1, jobName: 'job', jobType: 'SQL', runtimeMode: mode })?.runtimeMode).toBe(mode);
      expect(toNode({ nodeType: 'FLINK', jobRuntimeMode: mode }).jobRuntimeMode).toBe(mode);
      expect(toVersionSnapshot({ snapshotJson: JSON.stringify({ nodes: [{ nodeType: 'FLINK', jobRuntimeMode: mode }] }) }).nodes[0].jobRuntimeMode).toBe(mode);
    }
  });
  it('does not infer a mode for shell nodes or legacy snapshots', () => {
    expect(toAtomicJob({ id: 1, jobName: 'shell', jobType: 'SHELL', runtimeMode: 'BATCH' })?.runtimeMode).toBeUndefined();
    expect(toNode({ nodeType: 'SHELL', jobRuntimeMode: 'BATCH' }).jobRuntimeMode).toBeUndefined();
    expect(toVersionSnapshot({ snapshotJson: JSON.stringify({ nodes: [{ nodeType: 'FLINK' }] }) }).nodes[0].jobRuntimeMode).toBeUndefined();
  });
});
