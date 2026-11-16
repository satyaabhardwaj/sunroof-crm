import { Factory, ListChecks, PencilRuler, Ruler, Settings, UserCog, Wallet, type LucideIcon } from "lucide-react";
import type { Department } from "@/types/sunroof";

export type NavItem = { href: string; label: string; short?: string; icon: LucideIcon };

export const DEPARTMENT_NAV: Record<Department, NavItem> = {
  design: { href: "/design", label: "Design", icon: PencilRuler },
  "design-head": { href: "/design-head", label: "Design Head", short: "Head", icon: UserCog },
  measurement: { href: "/measurement", label: "Measurement", short: "Visits", icon: Ruler },
  accounts: { href: "/accounts", label: "Accounts", icon: Wallet },
  factory: { href: "/factory", label: "Factory", icon: Factory },
};
export const TASKS_NAV: NavItem = { href: "/tasks", label: "Tasks", icon: ListChecks };
export const SETTINGS_NAV: NavItem = { href: "/settings", label: "Settings", icon: Settings };

/** Routes still drawn by the legacy screens (light only until each is rebuilt). */
export const LEGACY_ROUTES = ["/design", "/design-head", "/measurement", "/accounts", "/factory"];
export const isLegacyRoute = (path: string) => LEGACY_ROUTES.some((r) => path === r || path.startsWith(r + "/"));
