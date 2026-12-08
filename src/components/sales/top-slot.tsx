"use client";
import { useEffect, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";

/**
 * A place in the sales top bar a page can fill (9 Dec 2026, owner: "the name and month in the top bar, the search, the
 * bin and the reminders at the top too"): the shell renders the places (sameer-shell.tsx), a page puts its own things
 * there. Outside the shell (a page shown on its own) `fallback` is shown where the page put it.
 */
export type SlotName = "page" | "search" | "tools";

export function useTopSlot(name: SlotName) {
  const [el, setEl] = useState<HTMLElement | null>(null);
  useEffect(() => setEl(document.getElementById("topbar-" + name)), [name]);
  return el;
}

export function TopSlot({ name, children, fallback = null }: { name: SlotName; children: ReactNode; fallback?: ReactNode }) {
  const el = useTopSlot(name);
  return el ? createPortal(children, el) : <>{fallback}</>;
}
