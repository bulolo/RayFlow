import { oneDark } from '@codemirror/theme-one-dark';
import { EditorView } from '@codemirror/view';
import { floatingSearch } from '@/components/ui/codemirror-search';

export const CODE_EDITOR_BASIC_SETUP = {
  autocompletion: true,
  bracketMatching: true,
  closeBrackets: true,
  foldGutter: true,
  highlightActiveLine: true,
  highlightActiveLineGutter: true,
  lineNumbers: true,
};

export const CODE_EDITOR_VISUAL_EXTENSIONS = [
  floatingSearch,
  oneDark,
  EditorView.lineWrapping,
  EditorView.theme({
    '&': {
      height: '100%',
      fontSize: '12px',
      backgroundColor: '#0f172a',
    },
    '.cm-editor': { height: '100%' },
    '.cm-scroller': {
      flex: '1 1 0',
      minHeight: '0',
      overflow: 'auto',
      fontFamily: 'var(--font-mono), ui-monospace, SFMono-Regular, Menlo, monospace',
      lineHeight: '1.6',
    },
    '.cm-content, .cm-gutter': { minHeight: '100%' },
    '.cm-gutters': {
      backgroundColor: '#f1f5f9',
      color: '#475569',
      borderRight: '1px solid #cbd5e1',
    },
    '.cm-gutter-element': { color: '#475569 !important' },
    '.cm-activeLine': {
      backgroundColor: 'rgba(248, 250, 252, 0.08) !important',
      boxShadow: 'inset 0 0 0 1px rgba(148, 163, 184, 0.12)',
    },
    '.cm-activeLineGutter': {
      backgroundColor: '#e2e8f0 !important',
      color: '#334155 !important',
    },
    '.cm-focused .cm-activeLine': { backgroundColor: 'rgba(255, 255, 255, 0.12) !important' },
    '.cm-focused .cm-activeLineGutter': {
      backgroundColor: '#dbeafe !important',
      color: '#1e3a8a !important',
    },
    '.cm-selectionBackground, .cm-content ::selection': {
      backgroundColor: 'rgba(59, 130, 246, 0.28) !important',
    },
  }),
];
