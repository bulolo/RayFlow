import { describe, expect, it } from 'vitest';
import { publishActionTooltip, publishAttentionTone } from './publish-status';

describe('publishActionTooltip', () => {
  it('explains that a saved draft still needs publishing', () => {
    expect(publishActionTooltip({ publishStatus: 'OUTDATED' }, true, ''))
      .toContain('草稿状态：已修改，尚未发布');
  });

  it('shows the latest published version', () => {
    expect(publishActionTooltip({ publishStatus: 'PUBLISHED', latestVersionName: 'V4' }, true, ''))
      .toContain('最新发布：V4');
  });

  it('compares the running and latest published versions', () => {
    const tooltip = publishActionTooltip({
      status: 'RUNNING',
      publishStatus: 'PUBLISHED',
      currentRunningVersionName: 'V3',
      latestVersionName: 'V4',
    }, true, '');

    expect(tooltip.split('\n')).toEqual([
      '操作：发布当前保存定义',
      '当前运行：V3',
      '最新发布：V4（重新运行后生效）',
      '本次发布：将创建新版本',
    ]);
  });

  it('keeps the disabled reason', () => {
    expect(publishActionTooltip({}, false, '镜像构建中'))
      .toBe('发布不可用\n原因：镜像构建中');
  });

  it('explains that editor changes are saved before publishing', () => {
    expect(publishActionTooltip({ publishStatus: 'PUBLISHED', latestVersionName: 'V4' }, true, '', {
      hasUnsavedChanges: true,
    }).split('\n')).toEqual([
      '操作：保存当前草稿并发布新版本',
      '最新发布：V4',
      '草稿状态：有未保存修改（发布时会先保存）',
    ]);
  });
});

describe('publishAttentionTone', () => {
  it('prioritizes unpublished editor changes', () => {
    expect(publishAttentionTone({
      status: 'RUNNING',
      publishStatus: 'PUBLISHED',
      currentRunningVersionName: 'V3',
      latestVersionName: 'V4',
    }, true)).toBe('amber');
  });

  it('marks a newer published version waiting to run', () => {
    expect(publishAttentionTone({
      status: 'RUNNING',
      publishStatus: 'PUBLISHED',
      currentRunningVersionName: 'V3',
      latestVersionName: 'V4',
    })).toBe('blue');
  });

  it('does not mark an aligned published version', () => {
    expect(publishAttentionTone({
      status: 'RUNNING',
      publishStatus: 'PUBLISHED',
      currentRunningVersionName: 'V4',
      latestVersionName: 'V4',
    })).toBeUndefined();
  });
});
