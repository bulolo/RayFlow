'use client';

import { useEffect } from 'react';
import { matchEditorShortcut, type EditorShortcutAction } from '@/features/development/lib/editor-shortcuts';

type ShortcutHandler = {
  disabled?: boolean;
  run: () => void;
};

type DevelopmentEditorShortcutHandlers = Partial<Record<EditorShortcutAction, ShortcutHandler>>;

function isDialogShortcutTarget(target: EventTarget | null) {
  return target instanceof Element && Boolean(target.closest('[role="dialog"]'));
}

export function useDevelopmentEditorShortcuts(handlers: DevelopmentEditorShortcutHandlers) {
  const format = handlers.format;
  const preview = handlers.preview;
  const publish = handlers.publish;
  const run = handlers.run;
  const save = handlers.save;
  const stop = handlers.stop;
  const validate = handlers.validate;

  useEffect(() => {
    const currentHandlers: DevelopmentEditorShortcutHandlers = { format, preview, publish, run, save, stop, validate };
    const handleShortcut = (event: KeyboardEvent) => {
      if (event.defaultPrevented || event.isComposing || event.repeat || isDialogShortcutTarget(event.target)) return;
      const action = matchEditorShortcut(event);
      if (!action) return;
      const handler = currentHandlers[action];
      if (!handler) return;

      event.preventDefault();
      if (!handler.disabled) handler.run();
    };

    window.addEventListener('keydown', handleShortcut, true);
    return () => window.removeEventListener('keydown', handleShortcut, true);
  }, [format, preview, publish, run, save, stop, validate]);
}
