"use client";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { createApiClient } from "@/lib/api-client";

/* eslint-disable @typescript-eslint/no-explicit-any */
/** One lead row of the sheet (from /api/sales/sheet): Zoho's Qualified Lead plus Sameer's own columns. */
export type Lead = {
  dealId: string; Client_Name?: string; Date_Given?: string | null; Pipeline_Disposition?: string | null; Zoho_Disposition?: string;
  Zoho_Stage?: string; Value?: number | null; Closure_Week?: string | null; Lead_Source?: string; Mobile?: string; Area?: string;
  /** The sales pages' stage (the lead qualification form on its own); Zoho's own lead source, region, next follow-up and wellness specialist call day. */
  Stage?: string; Source?: string | null; Region?: string | null; Follow_Up?: string | null; WS_Call?: string | null;
};
export type SalesSheet = {
  rows: Record<string, Lead[]>; smIds: Record<string, string>; targets: Record<string, Record<string, number>>;
  canEdit: boolean; fyStart: string;
  config: {
    masterTab: string; dispositions: string[]; fyStartMonth: number;
    /** Colour names per Zoho disposition / Pipeline disposition (tones.ts); the stages still in play; the two lead sources (PSM first). */
    stageTones: Record<string, string>; dispositionTones: Record<string, string>; openStages: string[]; sources: [string, string];
    /** Stages a lead is finished in (no reminders). */
    finalStages: string[];
    /** Zoho's own colour per choice: zohoColours.Region["Delhi NCR"] = "#f5c72f" (backend/zoho_blueprints/deal_colours.json). */
    zohoColours: Record<string, Record<string, string>>;
    /** A button per stage opening the team's tool (quote maker, design software). */
    stageTools: Record<string, { label: string; url: string }>;
  } & Record<string, any>;
  /** The Master Sheet's stage dropdown, and the sales pages' (with the lead qualification form). */
  zohoChoices: string[]; stageChoices: string[]; pushMode: string;
  /** Value the Sales Head marked Closed, per sales manager and month of the week of closure (worked out on the server). */
  achieved: Record<string, Record<string, number>>;
  /** The opening bucket, per sales manager and month: their Confirmed cases closing that month, registered on the last day
   *  of the month before and never changed (backend/sales_openings.py). */
  openings?: Record<string, Record<string, { value: number; leads: number; capturedAt: string; late: boolean }>>;
  /** Set when a sales manager is signed in: their tab. Only that tab is sent, without Pipeline disposition. */
  me: string | null;
};
export type Row = Lead & { sm: string };

const api = createApiClient();
/** The sheet's data, shared by every Sales Head page (same cache as the Google Sheet). */
export function useSalesSheet({ enabled = true }: { enabled?: boolean } = {}) {
  const qc = useQueryClient();
  const q = useQuery({ queryKey: ["sales-sheet"], enabled, queryFn: async () => (await api.get<SalesSheet>("/api/sales/sheet")).data, refetchInterval: 30000 });
  return { ...q, reload: () => qc.invalidateQueries({ queryKey: ["sales-sheet"] }) };
}
export const allRows = (d: SalesSheet | undefined): Row[] =>
  Object.entries(d?.rows ?? {}).flatMap(([sm, leads]) => leads.map((l) => ({ ...l, sm })));

const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
/** "FY26/27 Q3 Week 7 (November)" → "2026-11" (the month a closure counts in). */
export function weekMonth(week: string | null | undefined, fyStartMonth = 4): string | null {
  const m = /FY(\d\d)\/\d\d.*\((\w+)\)/.exec(week || "");
  if (!m) return null;
  const month = MONTHS.indexOf(m[2]) + 1;
  if (!month) return null;
  const year = 2000 + +m[1] + (month >= fyStartMonth ? 0 : 1);
  return `${year}-${String(month).padStart(2, "0")}`;
}
/** "FY26/27 Q3 Week 7 (November)" → "Q3 · Wk 7 · Nov" */
export const shortWeek = (w?: string | null) => {
  const m = /Q(\d) Week (\d+) \((\w{3})/.exec(w || "");
  return m ? `Q${m[1]} · Wk ${m[2]} · ${m[3]}` : w || "—";
};
export const monthLabel = (key: string) => new Date(key + "-01T00:00:00").toLocaleDateString("en-IN", { month: "long", year: "numeric" });
export const rupees = (n: number | null | undefined) => (n == null ? "—" : "₹" + new Intl.NumberFormat("en-IN", { maximumFractionDigits: 0 }).format(n));
export const lakh = (n: number | null | undefined) => {
  if (n == null) return "—";
  if (Math.abs(n) >= 1e7) return "₹" + (n / 1e7).toFixed(2).replace(/\.?0+$/, "") + " Cr";
  if (Math.abs(n) >= 1e5) return "₹" + (n / 1e5).toFixed(1).replace(/\.0$/, "") + "L";
  return rupees(n);
};
/** This month on the user's own calendar, "YYYY-MM" (not UTC). */
export const thisMonth = () => new Date().toLocaleDateString("en-CA").slice(0, 7);

/** The months of the financial year from its start to `month` (inclusive), "YYYY-MM". */
export function fyMonths(fyStart: string, month: string): string[] {
  const out: string[] = [];
  for (let k = fyStart.slice(0, 7); k <= month && out.length < 12; ) {
    out.push(k);
    const [y, m] = k.split("-").map(Number);
    k = m === 12 ? `${y + 1}-01` : `${y}-${String(m + 1).padStart(2, "0")}`;
  }
  return out;
}
/** The financial year's quarters as month lists: Q1 = the first three months from fyStart, and so on. */
export function fyQuarters(fyStart: string): { id: string; months: string[] }[] {
  const all = fyMonths(fyStart, "9999-12");
  return [0, 1, 2, 3].map((i) => ({ id: "Q" + (i + 1), months: all.slice(i * 3, i * 3 + 3) }));
}

/** A lead's stage on the sales pages (the lead qualification form on its own), falling back to the Master Sheet's. */
export const stageOf = (r: Lead) => r.Stage ?? r.Zoho_Disposition ?? "";
