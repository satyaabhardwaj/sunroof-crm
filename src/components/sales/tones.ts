import type { CSSProperties } from "react";

/**
 * The colour names the sales config uses (backend/sales_sheet.json stageTones / dispositionTones) as classes: a row
 * tint, a pill and a dot each. Which stage gets which colour is config; only the palette lives here (full class
 * names, so Tailwind keeps them).
 */
export type Tone = { row: string; pill: string; dot: string };

const PALETTE: Record<string, Tone> = {
  sky: { row: "bg-sky-50/80 dark:bg-sky-400/5", pill: "bg-sky-100 text-sky-800 dark:bg-sky-400/15 dark:text-sky-200", dot: "bg-sky-500" },
  violet: { row: "bg-violet-50/80 dark:bg-violet-400/5", pill: "bg-violet-100 text-violet-800 dark:bg-violet-400/15 dark:text-violet-200", dot: "bg-violet-500" },
  yellow: { row: "bg-yellow-50/90 dark:bg-yellow-400/5", pill: "bg-yellow-100 text-yellow-900 dark:bg-yellow-400/15 dark:text-yellow-200", dot: "bg-yellow-600" },
  orange: { row: "bg-orange-50/90 dark:bg-orange-400/5", pill: "bg-orange-100 text-orange-900 dark:bg-orange-400/15 dark:text-orange-200", dot: "bg-orange-400" },
  slate: { row: "bg-slate-50 dark:bg-white/[.03]", pill: "bg-slate-200 text-slate-700 dark:bg-white/10 dark:text-slate-200", dot: "bg-slate-500" },
  red: { row: "bg-red-50/80 dark:bg-red-400/5", pill: "bg-red-100 text-red-800 dark:bg-red-400/15 dark:text-red-200", dot: "bg-red-500" },
  green: { row: "bg-green-50/80 dark:bg-green-400/5", pill: "bg-green-100 text-green-800 dark:bg-green-400/15 dark:text-green-200", dot: "bg-green-600" },
  blue: { row: "bg-blue-50/80 dark:bg-blue-400/5", pill: "bg-blue-100 text-blue-800 dark:bg-blue-400/15 dark:text-blue-200", dot: "bg-blue-500" },
  rose: { row: "bg-rose-50/80 dark:bg-rose-400/5", pill: "bg-rose-100 text-rose-900 dark:bg-rose-400/15 dark:text-rose-200", dot: "bg-rose-500" },
  cyan: { row: "bg-cyan-50/80 dark:bg-cyan-400/5", pill: "bg-cyan-100 text-cyan-900 dark:bg-cyan-400/15 dark:text-cyan-200", dot: "bg-cyan-600" },
  teal: { row: "bg-teal-50/80 dark:bg-teal-400/5", pill: "bg-teal-100 text-teal-900 dark:bg-teal-400/15 dark:text-teal-200", dot: "bg-teal-500" },
  amber: { row: "bg-amber-50/80 dark:bg-amber-400/5", pill: "bg-amber-100 text-amber-900 dark:bg-amber-400/15 dark:text-amber-200", dot: "bg-amber-500" },
};
const NONE: Tone = { row: "", pill: "bg-surface-2 text-muted-foreground", dot: "bg-border" };

/** The classes for a colour name from config (unknown or missing → neutral). */
export const tone = (name?: string | null): Tone => (name && PALETTE[name]) || NONE;

/** A light colour per period of the year (the prototype's periodTones): YTD sky, Q1 amber, Q2 blue, Q3 green, Q4 violet. */
export const PERIOD_ROW: Record<string, string> = {
  YTD: PALETTE.sky.row, Q1: PALETTE.amber.row, Q2: PALETTE.blue.row, Q3: PALETTE.green.row, Q4: PALETTE.violet.row,
};

/**
 * A chip in the colour Zoho shows that choice in (its picklist colour, e.g. Region "Delhi NCR" #f5c72f): a soft tint of it
 * with text mixed toward the page's own ink, so it reads in light and dark. No colour from Zoho: the plain chip.
 */
export function zohoChip(hex: string | undefined): CSSProperties | undefined {
  if (!hex || !/^#[0-9a-f]{6}$/i.test(hex)) return undefined;
  return { backgroundColor: `color-mix(in srgb, ${hex} 24%, transparent)`, color: `color-mix(in srgb, ${hex} 45%, rgb(var(--foreground)))` };
}

/** The Google Sheet's own colour for a Pipeline disposition or a stage (config.sheetColours, read on the server from the
 *  sheet's conditional formatting): exactly the fill and ink the sheet shows. A stage takes its Zoho column label's colour
 *  ("Design Discussion - Maybe"); a stage the sheet has no label for (the Lead Qualification Form) takes its disposition's. */
type SheetColour = { bg?: string | null; fg?: string | null };
type SheetConfig = { [key: string]: unknown; sheetColours?: { pipeline?: Record<string, SheetColour>; zoho?: Record<string, SheetColour> }; zohoSheetLabels?: Record<string, string>; dispositionStages?: Record<string, string[]> };

const asStyle = (c?: SheetColour): CSSProperties | undefined => (c?.bg ? { backgroundColor: c.bg, color: c.fg ?? undefined } : undefined);

export function dispositionColour(config: SheetConfig, disposition?: string | null): CSSProperties | undefined {
  return disposition ? asStyle(config.sheetColours?.pipeline?.[disposition]) : undefined;
}

export function stageColour(config: SheetConfig, stage?: string | null): CSSProperties | undefined {
  if (!stage) return undefined;
  const label = config.zohoSheetLabels?.[stage];
  if (label) return asStyle(config.sheetColours?.zoho?.[label]);
  const disposition = Object.entries(config.dispositionStages ?? {}).find(([, stages]) => stages.includes(stage))?.[0];
  return dispositionColour(config, disposition);
}
