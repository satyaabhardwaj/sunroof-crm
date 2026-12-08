/**
 * Next.js routing for the artifact: the page lives in the address's #name (the only part an artifact may change), the
 * query (?sm=Agha Faize) is kept in memory. "/sales-head/data?sm=X" <-> "#data".
 */
import { useSyncExternalStore } from "react";

const ROUTES: Record<string, string> = {
  "/sales-head": "sheet", "/sales-head/data": "data", "/sales-head/sm": "sm", "/sales-head/dashboard": "dashboard",
  "/sales-head/incentive": "incentive", "/sales-head/bin": "bin", "/my-sheet": "my-sheet",
};
const BY_HASH = Object.fromEntries(Object.entries(ROUTES).map(([p, h]) => [h, p]));
let query = new URLSearchParams();
const listeners = new Set<() => void>();
let home = "/sales-head";
export const setHome = (path: string) => (home = path);

export function currentPath() {
  const h = typeof location === "undefined" ? "" : location.hash.slice(1);
  return BY_HASH[h] || home;
}
export function navigate(href: string, replace = false) {
  const [path, qs] = href.split("?");
  query = new URLSearchParams(qs || "");
  const hash = "#" + (ROUTES[path] || ROUTES[home]);
  if (replace) history.replaceState(null, "", hash);
  else if (location.hash !== hash) location.hash = hash;
  listeners.forEach((f) => f());
  window.scrollTo(0, 0);
}
if (typeof window !== "undefined") window.addEventListener("hashchange", () => listeners.forEach((f) => f()));
const subscribe = (f: () => void) => (listeners.add(f), () => listeners.delete(f));
let version = 0;
listeners.add(() => version++);

export function usePathname() {
  return useSyncExternalStore(subscribe, currentPath, currentPath);
}
export function useSearchParams() {
  useSyncExternalStore(subscribe, () => version, () => version);
  return query;
}
export function useRouter() {
  return { push: (h: string) => navigate(h), replace: (h: string) => navigate(h, true), back: () => history.back(), refresh: () => undefined, prefetch: () => undefined };
}
export const redirect = (h: string) => navigate(h, true);
export const notFound = () => undefined;
export const hashOf = (href: string) => "#" + (ROUTES[href.split("?")[0]] || "");
