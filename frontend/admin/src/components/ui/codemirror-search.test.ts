import { expect, it } from 'vitest';
import { searchPanelOffset } from './codemirror-search';

const panel = { top: 10, bottom: 110, left: 400, right: 800 };

it('moves the floating search below a match near the start without adding layout space', () => {
  const match = { top: 14, bottom: 32, left: 450, right: 500 };
  const offset = searchPanelOffset(panel, match, 600);
  expect(panel.top + offset).toBeGreaterThan(match.bottom);
  expect(panel.bottom + offset).toBeLessThan(600);
});

it('keeps the search at the top right when the match does not overlap', () => {
  expect(searchPanelOffset(panel, { top: 14, bottom: 32, left: 50, right: 100 }, 600)).toBe(0);
  expect(searchPanelOffset(panel, { top: 210, bottom: 232, left: 450, right: 500 }, 600)).toBe(0);
});
