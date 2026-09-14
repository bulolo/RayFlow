'use client';

import { useEffect, useRef } from 'react';

export function getDragScrollSpeed(pointerY: number, top: number, bottom: number) {
  if (pointerY < top || pointerY > bottom || bottom <= top) return 0;
  const edge = Math.min(64, (bottom - top) / 3);
  if (pointerY < top + edge) return -600 * (1 - (pointerY - top) / edge);
  if (pointerY > bottom - edge) return 600 * (1 - (bottom - pointerY) / edge);
  return 0;
}

export function useJobTreeAutoScroll(dragging: boolean) {
  const scrollRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const container = scrollRef.current;
    if (!dragging || !container) return;

    let frame: number | null = null;
    let pointerY: number | null = null;
    let lastTime: number | null = null;

    function stop() {
      if (frame !== null) cancelAnimationFrame(frame);
      frame = null;
      pointerY = null;
      lastTime = null;
    }

    function currentSpeed() {
      if (pointerY === null || !container) return 0;
      const { top, bottom } = container.getBoundingClientRect();
      const speed = getDragScrollSpeed(pointerY, top, bottom);
      if (speed < 0 && container.scrollTop <= 0) return 0;
      if (speed > 0 && container.scrollTop >= container.scrollHeight - container.clientHeight) return 0;
      return speed;
    }

    function tick(time: number) {
      frame = null;
      const speed = currentSpeed();
      if (!speed || !container) {
        stop();
        return;
      }
      const elapsed = lastTime === null ? 16 : Math.min(time - lastTime, 32);
      lastTime = time;
      container.scrollTop += speed * elapsed / 1000;
      const atBoundary = speed < 0
        ? container.scrollTop <= 0
        : container.scrollTop >= container.scrollHeight - container.clientHeight;
      if (atBoundary) stop();
      else frame = requestAnimationFrame(tick);
    }

    function onDragOver(event: DragEvent) {
      event.preventDefault();
      pointerY = event.clientY;
      if (!currentSpeed()) {
        stop();
        return;
      }
      if (frame === null) frame = requestAnimationFrame(tick);
    }

    function onDragLeave(event: DragEvent) {
      const related = event.relatedTarget;
      if (!(related instanceof Node) || !container?.contains(related)) stop();
    }

    // Group drop targets stop propagation, so observe drag events in capture.
    container.addEventListener('dragover', onDragOver, true);
    container.addEventListener('dragleave', onDragLeave, true);
    document.addEventListener('drop', stop, true);
    document.addEventListener('dragend', stop, true);
    window.addEventListener('blur', stop);
    return () => {
      stop();
      container.removeEventListener('dragover', onDragOver, true);
      container.removeEventListener('dragleave', onDragLeave, true);
      document.removeEventListener('drop', stop, true);
      document.removeEventListener('dragend', stop, true);
      window.removeEventListener('blur', stop);
    };
  }, [dragging]);

  return scrollRef;
}
