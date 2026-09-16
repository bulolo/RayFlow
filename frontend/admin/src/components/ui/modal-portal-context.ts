'use client';

import { createContext, useContext } from 'react';

// Keep floating controls inside their owning dialog's focus boundary.
export const ModalPortalContext = createContext<HTMLElement | null>(null);
export function useModalPortal() {
  return useContext(ModalPortalContext);
}
