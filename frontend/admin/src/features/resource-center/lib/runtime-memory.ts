const mibFactors: Record<string, number> = { Ki: 1 / 1024, Mi: 1, Gi: 1024, Ti: 1024 ** 2, Pi: 1024 ** 3, Ei: 1024 ** 4 };
const quantityPattern = /^(\d+(?:\.\d+)?)\s*(Ki|Mi|Gi|Ti|Pi|Ei)$/;
const amountPattern = /^\d+(?:\.\d+)?$/;

export function validMemoryAmount(amount: number, integerMiB = false): boolean {
  return amount > 0 && Number.isSafeInteger(amount * 1024) && (!integerMiB || Number.isInteger(amount));
}

export function validCpu(value?: number): boolean {
  return value == null || (Number.isFinite(value) && value >= 0.001 && value <= 1024 && /^\d+(?:\.\d{1,3})?$/.test(String(value)));
}

export type MemoryUnit = 'MiB' | 'GiB';
export type MemoryDraft = { amount: string; unit: MemoryUnit; legacy?: string };

export function memoryDraft(value?: string | number): MemoryDraft {
  if (typeof value === 'number') return { amount: Number.isFinite(value) ? String(value) : '', unit: 'MiB' };
  if (!value?.trim()) return { amount: '', unit: 'MiB' };
  const match = quantityPattern.exec(value.trim());
  if (!match) return { amount: '', unit: 'MiB', legacy: value };
  return match[2] === 'Gi' ? { amount: match[1], unit: 'GiB' } : { amount: memoryInMiB(value), unit: 'MiB' };
}

export function draftMiB(draft: MemoryDraft): number {
  if (!amountPattern.test(draft.amount) || draft.legacy) return NaN;
  return Number(draft.amount) * (draft.unit === 'GiB' ? 1024 : 1);
}

export function switchMemoryUnit(draft: MemoryDraft, unit: MemoryUnit): MemoryDraft {
  if (draft.unit === unit) return draft;
  const amount = draftMiB(draft);
  return { ...draft, unit, amount: Number.isFinite(amount) ? String(amount / (unit === 'GiB' ? 1024 : 1)) : draft.amount };
}

export function draftQuantity(draft: MemoryDraft): string {
  if (draft.legacy) return draft.legacy;
  if (!draft.amount.trim()) return '';
  const amount = draftMiB(draft);
  if (!validMemoryAmount(amount)) return `${draft.amount}${draft.unit === 'GiB' ? 'Gi' : 'Mi'}`;
  if (draft.unit === 'GiB' && Number.isInteger(Number(draft.amount))) return `${Number(draft.amount)}Gi`;
  return memoryFromMiB(String(amount));
}

/** Display only; opening/editing unrelated fields never rewrites a saved quantity. */
export function memoryInMiB(quantity?: string): string {
  if (!quantity?.trim()) return '';
  const match = quantityPattern.exec(quantity.trim());
  return match ? String(Number(match[1]) * mibFactors[match[2]]) : quantity;
}

export function memoryFromMiB(value: string): string {
  if (!value.trim()) return '';
  const amount = Number(value);
  if (validMemoryAmount(amount)) {
    if (Number.isInteger(amount)) return `${amount}Mi`;
    if (Number.isInteger(amount * 1024)) return `${amount * 1024}Ki`;
  }
  // Preserve invalid input for validation; never round a resource request silently.
  return `${value}Mi`;
}

export function validMemoryMiB(value: string): boolean {
  if (!value.trim()) return true;
  return amountPattern.test(value) && validMemoryAmount(Number(value));
}
