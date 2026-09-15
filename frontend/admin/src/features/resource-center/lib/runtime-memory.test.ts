import { expect, it } from 'vitest';
import { memoryInMiB, memoryFromMiB, validMemoryMiB, memoryDraft, switchMemoryUnit, draftMiB, draftQuantity, validCpu, validMemoryAmount } from './runtime-memory';

it('shares exact memory and millicore validation', () => {
  for (const cpu of [undefined, 0.001, 0.25, 1.001, 1024]) expect(validCpu(cpu)).toBe(true);
  for (const cpu of [NaN, Infinity, 0, 0.0001, 0.1234, 1024.001]) expect(validCpu(cpu)).toBe(false);
  expect(validMemoryMiB(memoryInMiB('1.5Gi'))).toBe(true);
  expect(validMemoryAmount(0.5)).toBe(true);
  expect(validMemoryAmount(0.5, true)).toBe(false);
  expect(validMemoryAmount(NaN)).toBe(false);
});

it('switches units without changing the memory amount', () => {
  const original = memoryDraft('2048Mi');
  const gib = switchMemoryUnit(original, 'GiB');
  expect(gib).toEqual({ amount: '2', unit: 'GiB' });
  expect(draftMiB(gib)).toBe(2048);
  expect(switchMemoryUnit(gib, 'MiB')).toEqual(original);
  expect(draftQuantity(gib)).toBe('2Gi');
  expect(memoryDraft('2Gi')).toEqual({ amount: '2', unit: 'GiB' });
});

it('supports fractional GiB without rounding, including Gateway integer MiB storage', () => {
  const value = { amount: '1.5', unit: 'GiB' as const };
  expect(draftMiB(value)).toBe(1536);
  expect(draftQuantity(value)).toBe('1536Mi');
  expect(draftQuantity({ amount: '0.5', unit: 'MiB' })).toBe('512Ki');
  expect(draftMiB({ amount: '1.', unit: 'GiB' })).toBeNaN();
  expect(draftMiB({ amount: '-1', unit: 'GiB' })).toBeNaN();
  expect(draftMiB({ amount: '2G', unit: 'GiB' })).toBeNaN();
});

it('preserves ambiguous legacy values until the user explicitly replaces them', () => {
  for (const value of ['2G', '2g', '2048M', 'unknown']) {
    const draft = memoryDraft(value);
    expect(draft.legacy).toBe(value);
    expect(draft.amount).toBe('');
    expect(draftQuantity(switchMemoryUnit(draft, 'GiB'))).toBe(value);
    expect(draftMiB(draft)).toBeNaN();
  }
  expect(draftQuantity({ amount: '2', unit: 'GiB' })).toBe('2Gi');
});

it('displays legacy units as MiB without changing their size', () => {
  expect(memoryInMiB('1024Mi')).toBe('1024');
  expect(memoryInMiB('2Gi')).toBe('2048');
  expect(memoryInMiB('512Ki')).toBe('0.5');
  expect(memoryInMiB('1Ti')).toBe('1048576');
  expect(memoryInMiB(undefined)).toBe('');
});
it('serializes numeric input to Kubernetes quantities without rounding', () => {
  expect(memoryFromMiB('2048')).toBe('2048Mi');
  expect(memoryFromMiB('0.5')).toBe('512Ki');
  expect(memoryFromMiB('')).toBe('');
  expect(validMemoryMiB('0.00001')).toBe(false);
  expect(validMemoryMiB('1024Mi')).toBe(false);
  expect(validMemoryMiB('-1')).toBe(false);
  expect(validMemoryMiB('1024')).toBe(true);
});
