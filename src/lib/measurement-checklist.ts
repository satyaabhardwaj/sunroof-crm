import type { Order } from "@/types/sunroof";

/**
 * PROVISIONAL (owner, 17 Nov 2026): the measurement checklist is built from the Sunrooof Zoho order fields the
 * measurement person fills in, until Manish sends the real list. Zoho's own measurement step is a custom widget
 * its API does not expose. The screen shows a "Provisional" flag while this is true; set it to false (and replace
 * the items) once the real list is in. The measurement drawing (Zoho "Measurement") and site photos (Zoho
 * "Upload Site Images") are the file uploads above the checklist, so they are not repeated here.
 */
export const CHECKLIST_PROVISIONAL = true;

export type ChecklistItem = {
  key: "measurements" | "floor" | "areas" | "inChargePhone" | "map" | "video";
  label: string;
  /** The Zoho Orders_V2 field this comes from. */
  zoho: string;
  required: boolean;
  type: "text" | "number" | "tel" | "url" | "yesno";
  hint?: string;
};

export const MEASUREMENT_CHECKLIST: ChecklistItem[] = [
  { key: "measurements", label: "Site measurements", zoho: "Site_Measurements", required: true, type: "text", hint: "Main sizes, for example 12 x 18 ft" },
  { key: "floor", label: "Floor", zoho: "Floor", required: true, type: "text", hint: "Which floor the Sunrooof goes on" },
  { key: "areas", label: "Number of unique areas", zoho: "Number_of_Unique_Areas", required: true, type: "number" },
  { key: "inChargePhone", label: "Site in-charge phone", zoho: "Site_in_charge_Phone", required: false, type: "tel" },
  { key: "map", label: "Google Maps location", zoho: "Google_Map_Location", required: false, type: "url", hint: "Paste the link to the site's pin" },
  { key: "video", label: "Site video taken", zoho: "Upload_Site_Video", required: false, type: "yesno" },
];

export type ChecklistValues = Partial<Record<ChecklistItem["key"], string>>;

/** Lines are stored as "Label: value", so the designer and older visits read the same plain list. */
export function toLines(values: ChecklistValues, notes: string): string[] {
  const lines = MEASUREMENT_CHECKLIST.filter((i) => (values[i.key] ?? "").trim()).map((i) => `${i.label}: ${values[i.key]!.trim()}`);
  return [...lines, ...notes.split("\n").map((l) => l.trim()).filter(Boolean)];
}

/** Values back from saved lines, falling back to what Zoho already had for this order. */
export function fromLines(lines: string[], order: Pick<Order, "site">): { values: ChecklistValues; notes: string } {
  const values: ChecklistValues = {};
  const notes: string[] = [];
  for (const line of lines) {
    const item = MEASUREMENT_CHECKLIST.find((i) => line.startsWith(i.label + ": "));
    if (item) values[item.key] = line.slice(item.label.length + 2);
    else notes.push(line);
  }
  for (const item of MEASUREMENT_CHECKLIST) {
    const known = order.site?.[item.key as keyof NonNullable<Order["site"]>];
    if (!values[item.key] && known != null && known !== "") values[item.key] = String(known);
  }
  return { values, notes: notes.join("\n") };
}

export function missing(values: ChecklistValues): string[] {
  return MEASUREMENT_CHECKLIST.filter((i) => i.required && !(values[i.key] ?? "").trim()).map((i) => i.label);
}
