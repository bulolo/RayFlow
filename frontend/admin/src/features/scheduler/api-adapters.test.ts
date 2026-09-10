import { describe, expect, it } from 'vitest';
import { toVersionSnapshot } from '@/features/scheduler/api-adapters';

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
