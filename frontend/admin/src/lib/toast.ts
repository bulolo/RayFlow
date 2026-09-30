import { toast as sonnerToast } from 'sonner';
import type { ExternalToast } from 'sonner';

const copyErrorAction = (message: Parameters<typeof sonnerToast.error>[0]) => ({
  label: '复制',
  onClick: () => {
    const text = typeof message === 'string' || typeof message === 'number'
      ? String(message)
      : '错误提示';
    void navigator.clipboard.writeText(text)
      .then(() => sonnerToast.success('错误提示已复制'))
      .catch(() => sonnerToast.error('复制失败，请检查浏览器剪贴板权限'));
  },
});

function error(message: Parameters<typeof sonnerToast.error>[0], options?: ExternalToast) {
  const action = copyErrorAction(message);
  return sonnerToast.error(message, {
    ...options,
    action,
    cancel: options?.action ?? options?.cancel,
  });
}

export const toast = new Proxy(sonnerToast, {
  get(target, property, receiver) {
    if (property === 'error') return error;
    const value = Reflect.get(target, property, receiver) as unknown;
    return typeof value === 'function' ? value.bind(target) : value;
  },
});
