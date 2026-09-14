import { afterEach, expect, it, vi } from 'vitest';
import { useJobTreeAutoScroll } from './use-job-tree-auto-scroll';

const lifecycle = vi.hoisted(() => ({
  container: null as unknown,
  cleanup: undefined as (() => void) | undefined,
}));

vi.mock('react', () => ({
  useRef: () => ({ current: lifecycle.container }),
  useEffect: (setup: () => (() => void) | undefined) => { lifecycle.cleanup = setup(); },
}));

afterEach(() => {
  lifecycle.cleanup?.();
  vi.unstubAllGlobals();
});

it('pauses frames in the middle and at boundaries, then resumes on a new edge drag', () => {
  let scrollTop = 100;
  const container = Object.assign(new EventTarget(), {
    scrollHeight: 1000,
    clientHeight: 400,
    getBoundingClientRect: () => ({ top: 100, bottom: 500 }),
  });
  Object.defineProperty(container, 'scrollTop', {
    get: () => scrollTop,
    set: (value: number) => { scrollTop = Math.max(0, Math.min(600, value)); },
  });
  lifecycle.container = container;
  const frames = new Map<number, FrameRequestCallback>();
  let nextId = 0;
  vi.stubGlobal('requestAnimationFrame', (callback: FrameRequestCallback) => {
    frames.set(++nextId, callback);
    return nextId;
  });
  vi.stubGlobal('cancelAnimationFrame', (id: number) => frames.delete(id));
  vi.stubGlobal('document', new EventTarget());
  vi.stubGlobal('window', new EventTarget());
  useJobTreeAutoScroll(true);

  function drag(y: number) {
    const event = new Event('dragover', { cancelable: true });
    Object.defineProperty(event, 'clientY', { value: y });
    container.dispatchEvent(event);
  }
  function tick(time: number) {
    const [id, callback] = frames.entries().next().value!;
    frames.delete(id);
    callback(time);
  }

  drag(500);
  tick(16);
  tick(32);
  expect(scrollTop).toBeGreaterThan(100);
  expect(frames.size).toBe(1); // Keeps moving with a stationary pointer.
  drag(300);
  expect(frames.size).toBe(0);

  scrollTop = 599;
  drag(500);
  tick(1000);
  expect(scrollTop).toBe(600);
  expect(frames.size).toBe(0);
  drag(500);
  expect(frames.size).toBe(0);

  drag(100);
  tick(2000);
  expect(scrollTop).toBeLessThan(600);
  scrollTop = 1;
  tick(2016);
  expect(scrollTop).toBe(0);
  expect(frames.size).toBe(0);
  drag(100);
  expect(frames.size).toBe(0);

  drag(500);
  expect(frames.size).toBe(1);
  document.dispatchEvent(new Event('drop'));
  expect(frames.size).toBe(0);
  drag(500);
  lifecycle.cleanup?.();
  expect(frames.size).toBe(0);
});
