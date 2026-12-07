import { BadgePercent, Users, CalendarCheck, CalendarDays, FileText, Hammer, IndianRupee, Layers, LifeBuoy, Receipt, Sparkles, Truck, Wrench, UserRound, Workflow, Factory, Grid3x3, ListChecks, PencilRuler, Ruler, Search, Settings, UserCog, Wallet, type LucideIcon } from "lucide-react";
import type { Department } from "@/types/sunroof";

export type NavItem = { href: string; label: string; short?: string; icon: LucideIcon };

export const DEPARTMENT_NAV: Record<Department, NavItem> = {
  design: { href: "/design", label: "Design", icon: PencilRuler },
  "design-head": { href: "/design-head", label: "Design Head", short: "Head", icon: UserCog },
  measurement: { href: "/measurement", label: "Measurement", short: "Visits", icon: Ruler },
  accounts: { href: "/accounts", label: "Accounts", icon: Wallet },
  factory: { href: "/factory", label: "Factory", icon: Factory },
  "sales-head": { href: "/sales-head", label: "Sales Head", short: "Sheet", icon: Grid3x3 },
  "sales-manager": { href: "/my-sheet", label: "My sheet", short: "Mine", icon: UserRound },
};
export const TASKS_NAV: NavItem = { href: "/tasks", label: "Tasks", icon: ListChecks };
export const SETTINGS_NAV: NavItem = { href: "/settings", label: "Settings", icon: Settings };

/** Company-wide pages for admins and readers (7 Dec 2026): search over the Zoho mirror. */
export const COMPANY_NAV: NavItem[] = [
  { href: "/sales-head", label: "Sales Head sheet", short: "Sheet", icon: Grid3x3 },
  { href: "/sales-head/sm", label: "Sales managers", short: "SMs", icon: Users },
  { href: "/sales-head/incentive", label: "SM incentives", short: "Incentives", icon: BadgePercent },
  { href: "/search", label: "Search", icon: Search },
];

/**
 * Operations (8 Dec 2026): the operations renders shown inside Final CRM, one page each (`/operations/<id>`), drawn by
 * the prototype in _reference/prototype (server on 127.0.0.1:4400, embed mode) on its sample data, until each is built here.
 */
export const OPERATIONS_NAV: (NavItem & { id: string })[] = [
  { id: "workflow", href: "/operations/workflow", label: "Workflow", icon: Workflow },
  { id: "projects", href: "/operations/projects", label: "Projects", icon: Layers },
  { id: "visits", href: "/operations/visits", label: "Visits", icon: CalendarDays },
  { id: "designs", href: "/operations/designs", label: "Designs", icon: Sparkles },
  { id: "bookings", href: "/operations/bookings", label: "Order bookings", icon: FileText },
  { id: "payments", href: "/operations/payments", label: "Payments", icon: IndianRupee },
  { id: "vendorbills", href: "/operations/vendorbills", label: "Vendor bills", icon: Receipt },
  { id: "production", href: "/operations/production", label: "Factory jobs", icon: Hammer },
  { id: "shipments", href: "/operations/shipments", label: "Shipments", icon: Truck },
  { id: "installations", href: "/operations/installations", label: "Installations", icon: Wrench },
  { id: "service", href: "/operations/service", label: "Care tickets", icon: LifeBuoy },
  { id: "amc", href: "/operations/amc", label: "AMC contracts", icon: CalendarCheck },
];
