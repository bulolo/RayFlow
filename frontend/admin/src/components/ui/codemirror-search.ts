import { search } from '@codemirror/search';
import { EditorView, ViewPlugin } from '@codemirror/view';

type Bounds = { top: number; bottom: number; left: number; right: number };

export function searchPanelOffset(panel: Bounds, match: Bounds, viewportBottom: number) {
  const overlaps = match.right >= panel.left && match.left <= panel.right
    && match.bottom >= panel.top && match.top <= panel.bottom;
  if (!overlaps) return 0;
  const offset = match.bottom + 8 - panel.top;
  return panel.bottom + offset <= viewportBottom - 8 ? offset : 0;
}

const avoidSelectedMatch = ViewPlugin.fromClass(class {
  constructor(private view: EditorView) { this.measure(); }
  update() { this.measure(); }

  private measure() {
    this.view.requestMeasure({
      key: this,
      read: (view) => {
        const panel = view.dom.querySelector<HTMLElement>('.cm-search');
        const wrapper = panel?.parentElement;
        if (!panel || !wrapper) return null;
        const selection = view.state.selection.main;
        const from = selection.empty ? null : view.coordsAtPos(selection.from);
        const to = selection.empty ? null : view.coordsAtPos(selection.to);
        const bounds = wrapper.getBoundingClientRect();
        const offset = from && to ? searchPanelOffset(bounds, {
          top: Math.min(from.top, to.top),
          bottom: Math.max(from.bottom, to.bottom),
          left: from.top === to.top ? Math.min(from.left, to.left) : view.scrollDOM.getBoundingClientRect().left,
          right: from.top === to.top ? Math.max(from.right, to.right) : view.scrollDOM.getBoundingClientRect().right,
        }, view.scrollDOM.getBoundingClientRect().bottom) : 0;
        return { panel, wrapper, offset, height: bounds.height };
      },
      write: (result) => {
        if (!result) return;
        const { panel, wrapper, offset, height } = result;
        // Move only the visual panel: its wrapper retains stable scroll margins.
        panel.style.transform = offset ? `translateY(${offset}px)` : '';
        panel.style.maxHeight = offset ? `${height}px` : '';
        panel.style.overflow = offset ? 'auto' : '';
        wrapper.style.overflow = offset ? 'visible' : '';
      },
    });
  }

  destroy() {
    const panel = this.view.dom.querySelector<HTMLElement>('.cm-search');
    if (!panel) return;
    panel.style.transform = '';
    panel.style.maxHeight = '';
    panel.style.overflow = '';
    if (panel.parentElement) panel.parentElement.style.overflow = '';
  }
});

export const floatingSearch = [search({
  // Keep scroll margins aligned with the panel's floating top-right position.
  top: true,
  scrollToMatch: (range) => EditorView.scrollIntoView(range, { y: 'center' }),
}), avoidSelectedMatch];
