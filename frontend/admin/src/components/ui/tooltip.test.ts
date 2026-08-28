import { describe, expect, it } from 'vitest';
import { tooltipViewportOffset } from './tooltip';

describe('tooltipViewportOffset', () => {
  it('moves a tooltip back from the right edge', () => {
    expect(tooltipViewportOffset({
      bottom: 80,
      height: 40,
      left: 900,
      right: 1100,
      top: 40,
      width: 200,
    }, 1024, 768)).toEqual({ left: -84, top: 0 });
  });

  it('moves a tooltip back from the top-left corner', () => {
    expect(tooltipViewportOffset({
      bottom: 35,
      height: 40,
      left: -20,
      right: 180,
      top: -5,
      width: 200,
    }, 1024, 768)).toEqual({ left: 28, top: 13 });
  });

  it('keeps a tooltip that already fits', () => {
    expect(tooltipViewportOffset({
      bottom: 140,
      height: 40,
      left: 100,
      right: 300,
      top: 100,
      width: 200,
    }, 1024, 768)).toEqual({ left: 0, top: 0 });
  });
});
