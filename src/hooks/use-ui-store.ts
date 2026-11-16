"use client";
import { create } from "zustand";

export type ViewId = "cards" | "table" | "kanban" | "calendar" | "agenda" | "status";
export type Theme = "system" | "light" | "dark";

const KEY = "sunrooof.ui";
type Saved = { views: Record<string, ViewId>; theme: Theme; sidebarCollapsed: boolean };
function load(): Saved {
  const fallback: Saved = { views: {}, theme: "system", sidebarCollapsed: false };
  try {
    return { ...fallback, ...(JSON.parse(localStorage.getItem(KEY) || "{}") as Partial<Saved>) };
  } catch {
    return fallback;
  }
}
function save(s: Saved) {
  try {
    localStorage.setItem(KEY, JSON.stringify(s));
  } catch {
    /* private mode: preferences simply are not remembered */
  }
}

/**
 * Light client state only: which order sheet is open, filters, view per department, theme, sidebar.
 * `editing` counts open forms with unsaved input; background refresh pauses while it is above zero.
 */
type UiState = Saved & {
  hydrated: boolean;
  hydrate: () => void;
  openOrderId: string | null;
  openOrder: (id: string | null) => void;
  search: string;
  setSearch: (q: string) => void;
  person: string;
  setPerson: (id: string) => void;
  mobileNavOpen: boolean;
  setMobileNavOpen: (open: boolean) => void;
  editing: number;
  beginEdit: () => void;
  endEdit: () => void;
  setView: (department: string, view: ViewId) => void;
  setTheme: (theme: Theme) => void;
  setSidebarCollapsed: (collapsed: boolean) => void;
};

export const useUi = create<UiState>((set, get) => {
  const persist = () => {
    const { views, theme, sidebarCollapsed } = get();
    save({ views, theme, sidebarCollapsed });
  };
  return {
    views: {},
    theme: "system",
    sidebarCollapsed: false,
    hydrated: false,
    hydrate: () => {
      if (!get().hydrated) set({ ...load(), hydrated: true });
    },
    openOrderId: null,
    openOrder: (openOrderId) => set({ openOrderId }),
    search: "",
    setSearch: (search) => set({ search }),
    person: "",
    setPerson: (person) => set({ person }),
    mobileNavOpen: false,
    setMobileNavOpen: (mobileNavOpen) => set({ mobileNavOpen }),
    editing: 0,
    beginEdit: () => set((s) => ({ editing: s.editing + 1 })),
    endEdit: () => set((s) => ({ editing: Math.max(0, s.editing - 1) })),
    setView: (department, view) => (set((s) => ({ views: { ...s.views, [department]: view } })), persist()),
    setTheme: (theme) => (set({ theme }), persist()),
    setSidebarCollapsed: (sidebarCollapsed) => (set({ sidebarCollapsed }), persist()),
  };
});
