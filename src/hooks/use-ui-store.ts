"use client";
import { create } from "zustand";

export type ViewId = "cards" | "table" | "kanban" | "calendar" | "agenda" | "status" | "timeline";
/** The order filter bar: scope, urgency (the Overdue and Due soon tiles), "What's due" (any of) and "Where it is" (one). Keys are defined in lib/order-due. */
export type OrderFilters = { scope: "all" | "needs"; due: string[]; where: string | null; when?: "overdue" | "soon" | null };
export const NO_FILTERS: OrderFilters = { scope: "all", due: [], where: null, when: null };
export type Theme = "system" | "light" | "dark";

/**
 * Per-person preferences, kept in this browser under the signed-in email (two people sharing a computer keep their own).
 * `pinned`: the view each screen opens in. Trying another view does not change it; only Pin does.
 */
type Saved = {
  pinned: Record<string, ViewId>;
  theme: Theme;
  sidebarCollapsed: boolean;
  /** The view last chosen on screens that remember it (Design; a pinned view wins), and the last filters per screen. */
  lastViews: Record<string, ViewId>;
  filters: Record<string, OrderFilters>;
};
const keyFor = (user: string) => "sunrooof.ui." + (user || "anonymous").toLowerCase();
const fallback: Saved = { pinned: {}, theme: "system", sidebarCollapsed: false, lastViews: {}, filters: {} };

function load(user: string): Saved {
  try {
    const raw = JSON.parse(localStorage.getItem(keyFor(user)) || "null") as (Partial<Saved> & { views?: Record<string, ViewId> }) | null;
    if (raw) return { ...fallback, ...raw, pinned: raw.pinned ?? raw.views ?? {} };
    // First visit with per-person storage: start from this browser's earlier shared preferences, if any.
    const old = JSON.parse(localStorage.getItem("sunrooof.ui") || "{}") as Partial<Saved> & { views?: Record<string, ViewId> };
    return { ...fallback, theme: old.theme ?? fallback.theme, sidebarCollapsed: old.sidebarCollapsed ?? false, pinned: old.pinned ?? old.views ?? {} };
  } catch {
    return fallback;
  }
}
function save(user: string, s: Saved) {
  try {
    localStorage.setItem(keyFor(user), JSON.stringify(s));
  } catch {
    /* private mode: preferences simply are not remembered */
  }
}

/**
 * Light client state only: which order sheet is open, filters, view per screen, theme, sidebar.
 * `editing` counts open forms with unsaved input; background refresh pauses while it is above zero.
 */
type UiState = Saved & {
  user: string;
  hydrated: boolean;
  /** Load this person's saved preferences (called by the shell with the signed-in email). */
  setUser: (user: string) => void;
  hydrate: () => void;
  /** The view showing now on each screen (starts at the pinned one; not saved). */
  views: Record<string, ViewId>;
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
  /** `remember` also saves the choice for this person, so the screen opens in it next time. */
  setView: (screen: string, view: ViewId, remember?: boolean) => void;
  setFilters: (screen: string, filters: OrderFilters) => void;
  /** Open this screen in this view every time (or unpin when it is already pinned). */
  togglePin: (screen: string, view: ViewId) => void;
  setTheme: (theme: Theme) => void;
  setSidebarCollapsed: (collapsed: boolean) => void;
};

export const useUi = create<UiState>((set, get) => {
  const persist = () => {
    const { user, pinned, theme, sidebarCollapsed, lastViews, filters } = get();
    save(user, { pinned, theme, sidebarCollapsed, lastViews, filters });
  };
  return {
    ...fallback,
    user: "",
    hydrated: false,
    views: {},
    setUser: (user) => {
      if (get().hydrated && get().user === user) return;
      const saved = load(user);
      set({ ...saved, user, hydrated: true, views: { ...saved.lastViews, ...saved.pinned } });
    },
    hydrate: () => {
      if (!get().hydrated) get().setUser(get().user);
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
    setView: (screen, view, remember) => {
      set((s) => ({ views: { ...s.views, [screen]: view }, lastViews: remember ? { ...s.lastViews, [screen]: view } : s.lastViews }));
      if (remember) persist();
    },
    setFilters: (screen, filters) => (set((s) => ({ filters: { ...s.filters, [screen]: filters } })), persist()),
    togglePin: (screen, view) => {
      set((s) => {
        const pinned = { ...s.pinned };
        if (pinned[screen] === view) delete pinned[screen];
        else pinned[screen] = view;
        return { pinned, views: { ...s.views, [screen]: view } };
      });
      persist();
    },
    setTheme: (theme) => (set({ theme }), persist()),
    setSidebarCollapsed: (sidebarCollapsed) => (set({ sidebarCollapsed }), persist()),
  };
});
