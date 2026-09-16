const dialogs: HTMLElement[] = [];
let previousOverflow = '';

function focusableElements(root: HTMLElement) {
  return Array.from(
    root.querySelectorAll<HTMLElement>(
      'button, a[href], input, select, textarea, [tabindex], [contenteditable="true"]',
    ),
  ).filter(
    (element) =>
      element.tabIndex >= 0 &&
      !element.matches(':disabled') &&
      !element.closest('[hidden], [inert], [aria-hidden="true"]') &&
      element.getClientRects().length > 0 &&
      getComputedStyle(element).visibility !== 'hidden',
  );
}

/** Owns one dialog lifetime; only the topmost dialog handles focus and Escape. */
export function manageModalFocus(root: HTMLElement, close: () => void) {
  const previousFocus = document.activeElement instanceof HTMLElement ? document.activeElement : null;
  if (!dialogs.length) {
    previousOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
  }
  dialogs.push(root);
  const isTopmost = () => dialogs.at(-1) === root;
  const focusFirst = () => (focusableElements(root)[0] ?? root).focus();

  function onFocus(event: FocusEvent) {
    if (isTopmost() && event.target instanceof Node && !root.contains(event.target)) focusFirst();
  }

  function onKey(event: KeyboardEvent) {
    if (!isTopmost() || event.defaultPrevented || event.isComposing) return;
    if (event.key === 'Escape') {
      event.preventDefault();
      close();
    } else if (event.key === 'Tab') {
      const elements = focusableElements(root);
      const first = elements[0];
      const last = elements.at(-1);
      if (!first || !last) {
        event.preventDefault();
        root.focus();
      } else if (event.shiftKey && (document.activeElement === first || document.activeElement === root)) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && (document.activeElement === last || document.activeElement === root)) {
        event.preventDefault();
        first.focus();
      }
    }
  }

  document.addEventListener('focusin', onFocus);
  // Let nested controls consume Escape before closing their owning dialog.
  window.addEventListener('keydown', onKey);
  if (!root.contains(document.activeElement)) focusFirst();

  return () => {
    const wasTopmost = isTopmost();
    document.removeEventListener('focusin', onFocus);
    window.removeEventListener('keydown', onKey);
    const index = dialogs.indexOf(root);
    if (index >= 0) dialogs.splice(index, 1);
    if (!dialogs.length) document.body.style.overflow = previousOverflow;
    if (
      wasTopmost &&
      previousFocus?.isConnected &&
      (!dialogs.length || dialogs.at(-1)?.contains(previousFocus))
    ) {
      previousFocus.focus();
    } else if (wasTopmost && dialogs.length) {
      const parent = dialogs.at(-1)!;
      (focusableElements(parent)[0] ?? parent).focus();
    }
  };
}
