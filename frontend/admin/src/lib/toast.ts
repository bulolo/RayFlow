import { toast as sonnerToast } from 'sonner';
import type { ExternalToast } from 'sonner';
import { Copy } from 'lucide-react';
import { createElement } from 'react';
import { copyText } from './clipboard';

const copyErrorAction = (message: Parameters<typeof sonnerToast.error>[0]) => ({
  label: createElement('span', { className: 'inline-flex items-center', title: '复制错误信息' },
    createElement('span', { className: 'sr-only' }, '复制错误信息'),
    createElement(Copy, { 'aria-hidden': true, className: 'h-3.5 w-3.5' }),
  ),
  onClick: () => {
    const text = typeof message === 'string' || typeof message === 'number'
      ? String(message)
      : '错误提示';
    void copyText(text)
      .then((copied) => copied
        ? sonnerToast.success('错误提示已复制')
        : sonnerToast.error('复制失败，请手动选择错误信息'));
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
