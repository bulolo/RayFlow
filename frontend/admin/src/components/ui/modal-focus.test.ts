// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { manageModalFocus } from './modal-focus';

const cleanups: Array<() => void> = [];
function openDialog() {
  const root = document.createElement('div');
  root.tabIndex = -1;
  root.innerHTML = '<button>First</button><button disabled>Disabled</button><input><button>Last</button>';
  document.body.append(root);
  const close = vi.fn();
  const cleanup = manageModalFocus(root, close);
  let disposed = false;
  const dispose = () => {
    if (!disposed) {
      disposed = true;
      cleanup();
      root.remove();
    }
  };
  cleanups.push(dispose);
  return {
    root,
    close,
    dispose,
    first: root.querySelector('button')!,
    last: root.querySelectorAll('button')[2],
  };
}
function key(key: string, shiftKey = false) {
  const event = new KeyboardEvent('keydown', { key, shiftKey, bubbles: true, cancelable: true });
  document.activeElement?.dispatchEvent(event);
  return event;
}

beforeEach(() => {
  vi.spyOn(HTMLElement.prototype, 'getClientRects').mockReturnValue([{}] as unknown as DOMRectList);
});
afterEach(() => {
  cleanups.reverse().forEach((cleanup) => cleanup());
  cleanups.length = 0;
  document.body.innerHTML = '';
  document.body.style.overflow = '';
  vi.restoreAllMocks();
});

describe('modal focus lifetime', () => {
  it('focuses the first control and wraps Tab in both directions', () => {
    const dialog = openDialog();
    expect(document.activeElement).toBe(dialog.first);
    expect(key('Tab', true).defaultPrevented).toBe(true);
    expect(document.activeElement).toBe(dialog.last);
    key('Tab');
    expect(document.activeElement).toBe(dialog.first);
  });

  it('blocks background focus and restores the original trigger on close', () => {
    const trigger = document.createElement('button');
    document.body.append(trigger);
    trigger.focus();
    const dialog = openDialog();
    trigger.focus();
    expect(document.activeElement).toBe(dialog.first);
    dialog.dispose();
    expect(document.activeElement).toBe(trigger);
  });

  it('only closes the topmost dialog and preserves its parent scroll lock', () => {
    document.body.style.overflow = 'auto';
    const parent = openDialog();
    const child = openDialog();
    key('Escape');
    expect(child.close).toHaveBeenCalledOnce();
    expect(parent.close).not.toHaveBeenCalled();
    child.dispose();
    expect(document.activeElement).toBe(parent.first);
    expect(document.body.style.overflow).toBe('hidden');
    parent.dispose();
    expect(document.body.style.overflow).toBe('auto');
  });

  it('lets an inner control consume Escape', () => {
    const dialog = openDialog();
    dialog.first.addEventListener('keydown', (event) => event.preventDefault());
    key('Escape');
    expect(dialog.close).not.toHaveBeenCalled();
  });

  it('includes portal controls attached to the dialog', () => {
    const dialog = openDialog();
    const portalInput = document.createElement('input');
    dialog.root.append(portalInput);
    portalInput.focus();
    expect(document.activeElement).toBe(portalInput);
    key('Tab');
    expect(document.activeElement).toBe(dialog.first);
  });

  it('keeps focus on the dialog when all controls are disabled', () => {
    const dialog = openDialog();
    dialog.root.querySelectorAll('input,button').forEach((element) => element.setAttribute('disabled', ''));
    dialog.root.focus();
    key('Tab');
    expect(document.activeElement).toBe(dialog.root);
  });
});
