import { EditorState } from '@codemirror/state';

export const codeMirrorChinesePhrases = EditorState.phrases.of({
  Find: '查找',
  Replace: '替换',
  all: '全部',
  'by word': '整词',
  close: '关闭',
  'current match': '当前匹配',
  'Go to line': '跳转到行',
  go: '跳转',
  'match case': '区分大小写',
  next: '下一个',
  'on line': '行',
  previous: '上一个',
  regexp: '正则',
  replace: '替换',
  'replace all': '全部替换',
  'replaced $ matches': '已替换 $ 处匹配',
  'replaced match on line $': '已替换第 $ 行匹配',
});
