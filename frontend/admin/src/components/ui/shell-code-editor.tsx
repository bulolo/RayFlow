'use client';

import CodeMirror from '@uiw/react-codemirror';
import { StreamLanguage } from '@codemirror/language';
import { shell } from '@codemirror/legacy-modes/mode/shell';
import { EditorView } from '@codemirror/view';
import { codeMirrorChinesePhrases } from './codemirror-localization';
import { floatingSearch } from './codemirror-search';

const extensions = [StreamLanguage.define(shell), codeMirrorChinesePhrases, floatingSearch, EditorView.lineWrapping];

export function ShellCodeEditor({ content, onChange }: { content: string; onChange: (content: string) => void }) {
  return <CodeMirror value={content} onChange={onChange} height="420px" extensions={extensions} placeholder="#!/usr/bin/env bash" />;
}
