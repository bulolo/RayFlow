import { describe, expect, it } from 'vitest';
import { editorShortcutTooltip, matchEditorShortcut } from '@/features/development/lib/editor-shortcuts';

function keyboardEvent(overrides: Partial<KeyboardEvent>) {
  return {
    altKey: false,
    code: '',
    ctrlKey: false,
    key: '',
    metaKey: false,
    shiftKey: false,
    ...overrides,
  } as KeyboardEvent;
}

describe('development editor shortcuts', () => {
  it('matches the unified toolbar shortcuts', () => {
    expect(matchEditorShortcut(keyboardEvent({ code: 'KeyS', ctrlKey: true }))).toBe('save');
    expect(matchEditorShortcut(keyboardEvent({ code: 'KeyS', metaKey: true }))).toBe('save');
    expect(matchEditorShortcut(keyboardEvent({ code: 'KeyF', altKey: true, shiftKey: true }))).toBe('format');
    expect(matchEditorShortcut(keyboardEvent({ code: 'Enter', ctrlKey: true, shiftKey: true }))).toBe('validate');
    expect(matchEditorShortcut(keyboardEvent({ code: 'Enter', ctrlKey: true }))).toBe('preview');
    expect(matchEditorShortcut(keyboardEvent({ code: 'KeyP', metaKey: true, shiftKey: true }))).toBe('publish');
    expect(matchEditorShortcut(keyboardEvent({ code: 'F5' }))).toBe('run');
    expect(matchEditorShortcut(keyboardEvent({ code: 'F5', shiftKey: true }))).toBe('stop');
  });

  it('rejects incomplete or conflicting modifier combinations', () => {
    expect(matchEditorShortcut(keyboardEvent({ code: 'KeyS' }))).toBeNull();
    expect(matchEditorShortcut(keyboardEvent({ code: 'Enter', altKey: true, ctrlKey: true }))).toBeNull();
    expect(matchEditorShortcut(keyboardEvent({ code: 'F5', ctrlKey: true }))).toBeNull();
  });

  it('uses the same shortcut label in toolbar tooltips', () => {
    expect(editorShortcutTooltip('保存', 'save')).toBe('保存 (Ctrl/⌘+S)');
  });
});
