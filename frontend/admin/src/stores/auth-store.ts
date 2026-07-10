import { create } from 'zustand';
import type { UserProfile } from '@/shared/api/generated';

interface AuthState {
  sessionHydrated: boolean;
  authenticated: boolean;
  user: UserProfile | null;
  hydrateSession: () => void;
  setSession: (user?: UserProfile) => void;
  clearSession: () => void;
}

export const useAuthStore = create<AuthState>((set) => ({
  sessionHydrated: false,
  authenticated: false,
  user: null,
  hydrateSession: () => set({ sessionHydrated: true }),
  setSession: (user) => {
    set({ authenticated: true, sessionHydrated: true, user: user ?? null });
  },
  clearSession: () => {
    set({
      sessionHydrated: true,
      authenticated: false,
      user: null,
    });
  },
}));
