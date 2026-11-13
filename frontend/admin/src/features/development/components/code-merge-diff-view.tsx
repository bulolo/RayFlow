'use client';

import { StreamLanguage } from '@codemirror/language';
import { shell } from '@codemirror/legacy-modes/mode/shell';
import { json } from '@codemirror/lang-json';
import { sql } from '@codemirror/lang-sql';
import { MergeView } from '@codemirror/merge';
import { EditorState } from '@codemirror/state';
import { oneDark } from '@codemirror/theme-one-dark';
import { EditorView, lineNumbers } from '@codemirror/view';
import { useEffect, useMemo, useRef } from 'react';

const DIFF_EDITOR_THEME = EditorView.theme({
  '&': { height: '100%', fontSize: '11px', backgroundColor: '#020617' },
  '.cm-editor': { height: '100%' },
  '.cm-scroller': {
    fontFamily: 'var(--font-mono), ui-monospace, SFMono-Regular, Menlo, monospace',
    lineHeight: '1.55',
  },
  '.cm-content': { padding: '6px 0' },
  '.cm-line': { padding: '0 12px' },
  '.cm-gutters': { backgroundColor: '#0f172a', color: '#64748b', borderRight: '1px solid #1e293b' },
  '.cm-lineNumbers .cm-gutterElement': { minWidth: '2.75rem', padding: '0 10px 0 6px' },
  '.cm-activeLine, .cm-activeLineGutter': { backgroundColor: 'transparent !important' },
  '.cm-selectionBackground, .cm-content ::selection': { backgroundColor: 'rgba(59, 130, 246, 0.28) !important' },
  '.cm-changedLine': { backgroundColor: 'rgba(245, 158, 11, 0.12) !important' },
  '&.cm-merge-a .cm-changedLine': { backgroundColor: 'rgba(244, 63, 94, 0.12) !important' },
  '&.cm-merge-b .cm-changedLine': { backgroundColor: 'rgba(16, 185, 129, 0.12) !important' },
  '&.cm-merge-a .cm-changedText': {
    backgroundColor: 'rgba(244, 63, 94, 0.30) !important',
    backgroundImage: 'none !important',
  },
  '&.cm-merge-b .cm-changedText': {
    backgroundColor: 'rgba(16, 185, 129, 0.30) !important',
    backgroundImage: 'none !important',
  },
}, { dark: true });

export function CodeMergeDiffView({
  changesOnly,
  languageKind,
  left,
  right,
}: {
  changesOnly: boolean;
  languageKind: 'json' | 'sql' | 'shell';
  left: string;
  right: string;
}) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const languageExtension = useMemo(
    () => (languageKind === 'sql' ? sql({ upperCaseKeywords: true }) : languageKind === 'json' ? json() : StreamLanguage.define(shell)),
    [languageKind],
  );

  useEffect(() => {
    const parent = containerRef.current;
    if (!parent) return undefined;
    parent.textContent = '';
    const extensions = [
      lineNumbers(), languageExtension, oneDark,
      EditorState.readOnly.of(true), EditorView.editable.of(false), EditorView.lineWrapping, DIFF_EDITOR_THEME,
    ];
    const mergeView = new MergeView({
      a: { doc: left, extensions },
      b: { doc: right, extensions },
      parent,
      highlightChanges: true,
      gutter: true,
      collapseUnchanged: changesOnly ? { margin: 4, minSize: 12 } : undefined,
      diffConfig: { scanLimit: 10000, timeout: 1000 },
    });
    mergeView.dom.style.height = '100%';
    mergeView.dom.style.overflow = 'auto';
    mergeView.dom.style.backgroundColor = '#020617';
    const editorContainer = mergeView.dom.querySelector<HTMLElement>('.cm-mergeViewEditors');
    if (editorContainer) editorContainer.style.minHeight = '100%';
    const firstEditor = mergeView.dom.querySelector<HTMLElement>('.cm-mergeViewEditor:first-child');
    if (firstEditor) firstEditor.style.borderRight = '1px solid #1e293b';
    return () => mergeView.destroy();
  }, [changesOnly, languageExtension, left, right]);

  return <div ref={containerRef} className="h-full min-h-0" />;
}
