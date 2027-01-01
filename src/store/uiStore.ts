import { create } from 'zustand';

export type ToastVariant = 'success' | 'error' | 'warning' | 'info';

export interface ToastMessage {
  id: string;
  title: string;
  description?: string;
  variant: ToastVariant;
  action?: {
    label: string;
    onClick: () => void;
  };
}

const NAV_COLLAPSED_STORAGE_KEY = 'kle_nav_collapsed';

function readInitialCollapsed(): boolean {
  try {
    return window.localStorage.getItem(NAV_COLLAPSED_STORAGE_KEY) === 'true';
  } catch {
    return false;
  }
}

interface UiState {
  isNavCollapsed: boolean;
  isMobileNavOpen: boolean;
  toasts: ToastMessage[];
  pendingSubmissionsCount: number;
  pendingDraftsCount: number;
  toggleNavCollapsed: () => void;
  setNavCollapsed: (collapsed: boolean) => void;
  setMobileNavOpen: (open: boolean) => void;
  addToast: (toast: Omit<ToastMessage, 'id'>) => void;
  removeToast: (id: string) => void;
  setPendingCounts: (submissions: number, drafts: number) => void;
}

export const useUiStore = create<UiState>((set) => ({
  isNavCollapsed: readInitialCollapsed(),
  isMobileNavOpen: false,
  toasts: [],
  pendingSubmissionsCount: 3,
  pendingDraftsCount: 2,

  toggleNavCollapsed: () =>
    set((state) => {
      const next = !state.isNavCollapsed;
      try {
        window.localStorage.setItem(NAV_COLLAPSED_STORAGE_KEY, String(next));
      } catch {
        // ignore storage restrictions
      }
      return { isNavCollapsed: next };
    }),

  setNavCollapsed: (collapsed) => {
    try {
      window.localStorage.setItem(NAV_COLLAPSED_STORAGE_KEY, String(collapsed));
    } catch {
      // ignore storage restrictions
    }
    set({ isNavCollapsed: collapsed });
  },

  setMobileNavOpen: (open) => set({ isMobileNavOpen: open }),

  addToast: (toast) => {
    const id = `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
    set((state) => ({
      toasts: [...state.toasts, { ...toast, id }],
    }));
    setTimeout(() => {
      set((state) => ({
        toasts: state.toasts.filter((t) => t.id !== id),
      }));
    }, 4500);
  },

  removeToast: (id) =>
    set((state) => ({
      toasts: state.toasts.filter((t) => t.id !== id),
    })),

  setPendingCounts: (pendingSubmissionsCount, pendingDraftsCount) =>
    set({ pendingSubmissionsCount, pendingDraftsCount }),
}));
