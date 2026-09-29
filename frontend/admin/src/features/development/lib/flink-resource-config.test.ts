import { describe, expect, it } from 'vitest';
import {
  findStandaloneControlledFlinkConfig,
  findK8sResourceFlinkConfig,
  findK8sRuntimeStorageConfig,
  migrateK8sResourceFlinkConfig,
  migrateStandaloneControlledFlinkConfig,
  removeK8sRuntimeStorageConfig,
} from './flink-resource-config';

describe('K8s resource Flink config', () => {
  it('finds resource keys owned by the structured K8s form', () => {
    expect(findK8sResourceFlinkConfig(JSON.stringify({
      'execution.checkpointing.interval': '30s',
      'pipeline.name': 'legacy-name',
      'execution.runtime-mode': 'batch',
      'jobmanager.memory.process.size': '2048Mi',
      'parallelism.default': 4,
    }))).toEqual([
      { key: 'pipeline.name', label: '作业名称', value: 'legacy-name' },
      { key: 'execution.runtime-mode', label: '运行模式', value: 'batch' },
      { key: 'jobmanager.memory.process.size', label: 'JM 内存', value: '2048Mi' },
      { key: 'parallelism.default', label: '作业并行度', value: 4 },
    ]);
  });

  it('moves resource values to structured fields and removes duplicate config', () => {
    const result = migrateK8sResourceFlinkConfig({
      jobName: 'demo',
      description: '',
      jobTags: '',
      jobManagerMemory: '',
      parallelism: 33,
      flinkConfig: JSON.stringify({
        'execution.checkpointing.interval': '30s',
        'pipeline.name': 'legacy-name',
        'execution.runtime-mode': 'batch',
        'jobmanager.memory.process.size': '2048 mb',
        'kubernetes.jobmanager.cpu.amount': '0.5',
        'taskmanager.memory.process.size': '6g',
        'kubernetes.taskmanager.cpu.amount': '0.5',
        'taskmanager.numberOfTaskSlots': 4,
        'parallelism.default': 4,
      }),
    });

    expect(result.invalidKeys).toEqual([]);
    expect(result.migratedKeys).toHaveLength(8);
    expect(result.draft).toMatchObject({
      jobManagerMemory: '2048Mi',
      jobManagerCpu: 0.5,
      taskManagerMemory: '6Gi',
      taskManagerCpu: 0.5,
      taskSlots: 4,
      parallelism: 4,
    });
    expect(JSON.parse(result.draft.flinkConfig ?? '{}')).toEqual({
      'execution.checkpointing.interval': '30s',
    });
  });

  it('keeps invalid resource values in advanced config for correction', () => {
    const result = migrateK8sResourceFlinkConfig({
      jobName: 'demo',
      description: '',
      jobTags: '',
      flinkConfig: JSON.stringify({ 'taskmanager.numberOfTaskSlots': 'many' }),
    });

    expect(result.migratedKeys).toEqual([]);
    expect(result.invalidKeys).toEqual(['taskmanager.numberOfTaskSlots']);
    expect(JSON.parse(result.draft.flinkConfig ?? '{}')).toEqual({
      'taskmanager.numberOfTaskSlots': 'many',
    });
  });

  it('removes K8s storage directories so the runtime can generate per-job paths', () => {
    const draft = {
      jobName: 'demo',
      description: '',
      jobTags: '',
      flinkConfig: JSON.stringify({
        'execution.checkpointing.dir': 'file:///custom/checkpoints',
        'execution.checkpointing.savepoint-dir': 'file:///custom/savepoints',
        'execution.checkpointing.interval': '30s',
      }),
    };

    expect(findK8sRuntimeStorageConfig(draft.flinkConfig)).toHaveLength(2);
    expect(JSON.parse(removeK8sRuntimeStorageConfig(draft).flinkConfig ?? '{}')).toEqual({
      'execution.checkpointing.interval': '30s',
    });
  });
});

describe('Standalone controlled Flink config', () => {
  it('moves parallelism to the structured field and removes cluster-level slots', () => {
    const draft = {
      jobName: 'demo',
      description: '',
      jobTags: '',
      parallelism: 1,
      flinkConfig: JSON.stringify({
        'pipeline.name': 'legacy-name',
        'parallelism.default': 5,
        'execution.runtime-mode': 'batch',
        'taskmanager.numberOfTaskSlots': 5,
        'execution.checkpointing.interval': '30s',
      }),
    };

    expect(findStandaloneControlledFlinkConfig(draft.flinkConfig)).toHaveLength(4);
    const result = migrateStandaloneControlledFlinkConfig(draft);
    expect(result.invalidKeys).toEqual([]);
    expect(result.draft.parallelism).toBe(5);
    expect(JSON.parse(result.draft.flinkConfig ?? '{}')).toEqual({
      'execution.checkpointing.interval': '30s',
    });
  });

  it('keeps an invalid parallelism value for correction', () => {
    const result = migrateStandaloneControlledFlinkConfig({
      jobName: 'demo',
      description: '',
      jobTags: '',
      parallelism: 1,
      flinkConfig: JSON.stringify({ 'parallelism.default': 'many' }),
    });

    expect(result.invalidKeys).toEqual(['parallelism.default']);
    expect(JSON.parse(result.draft.flinkConfig ?? '{}')).toEqual({ 'parallelism.default': 'many' });
  });
});
