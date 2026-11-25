import { describe, expect, it } from 'vitest';
import { flinkJobSchedulePublishBadge } from '@/features/scheduler/utils';

describe('flinkJobSchedulePublishBadge', () => {
  it('keeps the runnable version label neutral while reporting unpublished draft changes', () => {
    expect(flinkJobSchedulePublishBadge('OUTDATED', 'V16')).toMatchObject({
      label: '运行版本 V16',
      statusLabel: '作业草稿待发布',
      tone: 'warning',
    });
  });

  it('reports a synchronized published version', () => {
    expect(flinkJobSchedulePublishBadge('PUBLISHED', 'V16')).toMatchObject({
      label: '运行版本 V16',
      statusLabel: '已同步',
      tone: 'success',
    });
  });

  it('distinguishes missing versions and image build states', () => {
    expect(flinkJobSchedulePublishBadge('UNPUBLISHED')).toMatchObject({
      label: '无运行版本',
      statusLabel: '未发布',
      tone: 'neutral',
    });
    expect(flinkJobSchedulePublishBadge('PUBLISHED', 'V17', 'BUILDING')).toMatchObject({
      label: '运行版本 V17',
      statusLabel: '镜像构建中',
      tone: 'info',
    });
    expect(flinkJobSchedulePublishBadge('PUBLISHED', 'V17', 'FAILED')).toMatchObject({
      label: '运行版本 V17',
      statusLabel: '镜像异常',
      tone: 'danger',
    });
  });
});
