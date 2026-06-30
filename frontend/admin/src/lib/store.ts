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
  sessionHydrated: boolean;
  token: string | null;
  user: AuthUser | null;
  setSettingsOpen: (open: boolean) => void;
  setSelectedOrg: (org: string) => void;
  hydrateSession: () => void;
  setSession: (token: string, user?: AuthUser) => void;
  clearSession: () => void;
}

export const useUIStore = create<UIState>((set) => ({
  settingsOpen: false,
  selectedOrg: '默认组织',
  sessionHydrated: false,
  token: null,
  user: null,
  setSettingsOpen: (open) => set({ settingsOpen: open }),
  setSelectedOrg: (org) => set({ selectedOrg: org }),
  hydrateSession: () => set({
    sessionHydrated: true,
    token: getToken(),
    user: getCurrentUser(),
  }),
  setSession: (token, user) => {
    saveSessionToStorage(token, user);
    set({ sessionHydrated: true, token, user: user ?? null });
  },
  clearSession: () => {
    clearSessionFromStorage();
    set({ sessionHydrated: true, token: null, user: null });
  },
}));
