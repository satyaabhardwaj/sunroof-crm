"use client";
import { create } from "zustand";

/** What is typed in the bottom search bar; every sales page filters by it. */
export const useSalesSearch = create<{ q: string; setQ: (q: string) => void }>((set) => ({ q: "", setQ: (q) => set({ q }) }));
