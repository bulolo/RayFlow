import { describe, expect, it } from 'vitest';
import { publishActionTooltip } from './job-ops-view-cells';

describe('publishActionTooltip', () => {
  it('explains that a saved draft still needs publishing', () => {
    expect(publishActionTooltip({ publishStatus: 'OUTDATED' }, true, ''))
      .toContain('草稿已修改但尚未发布');
  });

  it('shows the latest published version', () => {
    expect(publishActionTooltip({ publishStatus: 'PUBLISHED', latestVersionName: 'V4' }, true, ''))
      .toContain('最新发布 V4');
  });

  it('compares the running and latest published versions', () => {
    const tooltip = publishActionTooltip({
      status: 'RUNNING',
      publishStatus: 'PUBLISHED',
      currentRunningVersionName: 'V3',
      latestVersionName: 'V4',
    }, true, '');

    expect(tooltip).toContain('当前运行 V3');
    expect(tooltip).toContain('最新发布 V4');
    expect(tooltip).toContain('待重新运行后生效');
  });

  it('keeps the disabled reason', () => {
    expect(publishActionTooltip({}, false, '镜像构建中'))
      .toBe('发布不可用：镜像构建中');
  });
});
