import { create } from 'zustand';

interface AuthState {
  token: string | null;
  setToken: (token: string | null) => void;
  logout: () => void;
}

export const useAuthStore = create<AuthState>((set) => ({
  token: localStorage.getItem('rf_token'),
  setToken: (token) => {
    if (token) {
      localStorage.setItem('rf_token', token);
    } else {
      localStorage.removeItem('rf_token');
    }
    set({ token });
  },
  logout: () => {
    localStorage.removeItem('rf_token');
    set({ token: null });
  },
}));
