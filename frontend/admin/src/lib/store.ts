import { create } from 'zustand';
import {
  getCurrentUser,
  getToken,
  setSession as saveSessionToStorage,
  clearSession as clearSessionFromStorage,
  type AuthUser,
} from './auth';

interface UIState {
  settingsOpen: boolean;
  selectedOrg: string;
  token: string | null;
  user: AuthUser | null;
  setSettingsOpen: (open: boolean) => void;
  setSelectedOrg: (org: string) => void;
  setSession: (token: string, user?: AuthUser) => void;
  clearSession: () => void;
}

export const useUIStore = create<UIState>((set) => ({
  settingsOpen: false,
  selectedOrg: '默认组织',
  token: getToken(),
  user: getCurrentUser(),
  setSettingsOpen: (open) => set({ settingsOpen: open }),
  setSelectedOrg: (org) => set({ selectedOrg: org }),
  setSession: (token, user) => {
    saveSessionToStorage(token, user);
    set({ token, user: user ?? null });
  },
  clearSession: () => {
    clearSessionFromStorage();
    set({ token: null, user: null });
  },
}));
