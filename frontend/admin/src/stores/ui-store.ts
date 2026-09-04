import { create } from 'zustand';

interface UIState {
  platformOpen: boolean;
  setPlatformOpen: (open: boolean) => void;
}

export const useUIStore = create<UIState>((set) => ({
  platformOpen: false,
  setPlatformOpen: (open) => set({ platformOpen: open }),
}));
