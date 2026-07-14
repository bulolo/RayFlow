export type EditorShortcutAction = 'format' | 'preview' | 'publish' | 'run' | 'save' | 'stop' | 'validate';

type ShortcutDefinition = {
  alt: boolean;
  code: string;
  label: string;
  mod: boolean;
  shift: boolean;
};

export const EDITOR_SHORTCUTS: Record<EditorShortcutAction, ShortcutDefinition> = {
  save: { code: 'KeyS', mod: true, shift: false, alt: false, label: 'Ctrl/⌘+S' },
  format: { code: 'KeyF', mod: false, shift: true, alt: true, label: 'Shift+Alt+F' },
  validate: { code: 'Enter', mod: true, shift: true, alt: false, label: 'Ctrl/⌘+Shift+Enter' },
  preview: { code: 'Enter', mod: true, shift: false, alt: false, label: 'Ctrl/⌘+Enter' },
  publish: { code: 'KeyP', mod: true, shift: true, alt: false, label: 'Ctrl/⌘+Shift+P' },
  run: { code: 'F5', mod: false, shift: false, alt: false, label: 'F5' },
  stop: { code: 'F5', mod: false, shift: true, alt: false, label: 'Shift+F5' },
};

type ShortcutKeyboardEvent = Pick<KeyboardEvent, 'altKey' | 'code' | 'ctrlKey' | 'key' | 'metaKey' | 'shiftKey'>;

export function matchEditorShortcut(event: ShortcutKeyboardEvent): EditorShortcutAction | null {
  const code = event.code || event.key;
  const mod = event.ctrlKey || event.metaKey;
  for (const [action, shortcut] of Object.entries(EDITOR_SHORTCUTS) as Array<[EditorShortcutAction, ShortcutDefinition]>) {
    if (
      code === shortcut.code
      && mod === shortcut.mod
      && event.shiftKey === shortcut.shift
      && event.altKey === shortcut.alt
    ) {
      return action;
    }
  }
  return null;
}

export function editorShortcutTooltip(label: string, action: EditorShortcutAction) {
  return `${label} (${EDITOR_SHORTCUTS[action].label})`;
}
