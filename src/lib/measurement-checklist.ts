import type { Order } from "@/types/sunroof";

/**
 * The Sunrooof Site Measurement Requirements Checklist (owner's PDF, 17 Nov 2026), filled on site in the web app.
 * Mandatory, as said in the owner's meeting of 17 Nov: the rough sketch (measurement drawing), site photos and a site
 * video (the uploads above the checklist) and the Google Maps location. Every other line is optional: Y / N / NA with a
 * remark, or a reading. "Site measurements" from the earlier Zoho-based list was removed in that meeting.
 * Answers are saved as plain lines ("4.1 Door lintel level recorded: Y · remark") so the designer reads them as a list.
 */
export const CHECKLIST_PROVISIONAL = false;

export type Answer = "Y" | "N" | "NA";
/** A reading (typed value) or a Y/N/NA check, each with an optional remark. */
export type ChecklistItem = { key: string; label: string; hint?: string; kind: "reading" | "check"; required?: boolean; type?: "text" | "tel" | "url" };
export type ChecklistSection = { key: string; title: string; items: ChecklistItem[] };

const check = (key: string, label: string): ChecklistItem => ({ key, label, kind: "check" });

export const MEASUREMENT_CHECKLIST: ChecklistSection[] = [
  {
    key: "1", title: "1. Basic site information", items: [
      { key: "1.floor", label: "Floor number", kind: "reading", hint: "The floor the Sunrooof goes on" },
      { key: "1.contact", label: "Contact number (site contact)", kind: "reading", type: "tel" },
      { key: "1.map", label: "Google Maps location", kind: "reading", type: "url", required: true, hint: "Paste the link to the site's pin" },
    ],
  },
  {
    key: "3", title: "3. Site access and logistics", items: [
      { key: "3.A", label: "Access road width", kind: "reading", hint: "Standard: 20 ft or more. If less, record the actual width." },
      { key: "3.B", label: "Vehicle height clearance", kind: "reading", hint: "Standard: 4.75 m or more. If less, record the actual height." },
      { key: "3.D", label: "Service lift", kind: "reading", hint: "Available / not available; if available, weight limit and H × W × L" },
      { key: "3.E", label: "Staircase dimensions", kind: "reading", hint: "Stair height, width and turning radius, if the lift cannot be used" },
    ],
  },
  {
    key: "4", title: "4. Ceiling and structure", items: [
      check("4.1", "Door lintel level recorded"),
      check("4.2", "Beam drop / beam depth recorded"),
      check("4.3", "MEP services drop recorded (ducting, pipes, cable trays, sprinklers)"),
      check("4.4", "Existing false ceiling drop / channel drop recorded"),
      check("4.5", "All obstructions in the Sunrooof area marked and told to the design team"),
    ],
  },
  {
    key: "5", title: "5. Flooring and FFL", items: [
      check("5.1", "Flooring status confirmed (completed / pending)"),
      check("5.2", "Finished floor level (FFL) confirmed with client / site team"),
    ],
  },
  {
    key: "6", title: "6. Special site considerations", items: [
      check("6.1", "Special site conditions / execution constraints told to site group / design team"),
      check("6.2", "Areas with possible installation challenges highlighted"),
      check("6.3", "Client-specific special requirements recorded"),
    ],
  },
  {
    key: "7", title: "7. Drawing and layout", items: [
      check("7.1", "Entrance locations marked on the sketch"),
      check("7.2", "Area confirmed against approved / preliminary drawings"),
      check("7.3", "Pre-drawings shared and approved before final measurements"),
    ],
  },
  {
    key: "8", title: "8. Site photos and videos", items: [
      check("8.1", "Wide-angle video of all wall and ceiling conditions"),
      check("8.2", "360° site view captured"),
      check("8.3", "Clear photos of all walls, ceiling, windows, doors and surroundings"),
      check("8.4", "Site introduction video explaining the overall area"),
    ],
  },
  {
    key: "9", title: "9. General site condition", items: [
      check("9.1", "Wall condition recorded (plastered / painted / bare brick)"),
      check("9.2", "Power supply for tools (yes/no, phase, points)"),
      check("9.3", "Material unloading / staging area identified"),
      check("9.4", "Storage space for materials on site"),
      check("9.5", "Parking for the vehicle near the site"),
      check("9.6", "Site working hours / society or building restrictions noted"),
      check("9.7", "Security / watchman permission and entry pass process noted"),
      check("9.8", "Society NOC / documents needed for installation"),
      check("9.9", "Nearby fragile items / furniture needing protection noted"),
      check("9.10", "Safety hazards identified (electrical, height, structural)"),
      check("9.11", "Alternate access / freight elevator backup identified"),
    ],
  },
  {
    key: "10", title: "10. Documentation", items: [
      check("10.3", "All measurement references and site conditions documented clearly"),
    ],
  },
];

export const ALL_ITEMS = MEASUREMENT_CHECKLIST.flatMap((s) => s.items);
const prefix = (i: ChecklistItem) => (i.kind === "check" ? `${i.key} ${i.label}` : i.label);

/** One item's answer: a value (reading text, or Y/N/NA) and a remark. */
export type Entry = { value: string; remark: string };
export type ChecklistValues = Record<string, Entry>;
export const SIGN_OFF = "Signed off: captured accurately at site, with the rough sketch, photos and videos";

/** Lines are stored as "<label>: <value> · <remark>", plus free notes and the sign-off line. */
export function toLines(values: ChecklistValues, notes: string, signed: boolean): string[] {
  const lines = ALL_ITEMS.filter((i) => (values[i.key]?.value ?? "").trim() || (values[i.key]?.remark ?? "").trim()).map((i) => {
    const { value = "", remark = "" } = values[i.key]!;
    return `${prefix(i)}: ${value.trim() || "—"}${remark.trim() ? ` · ${remark.trim()}` : ""}`;
  });
  return [...lines, ...notes.split("\n").map((l) => l.trim()).filter(Boolean), ...(signed ? [SIGN_OFF] : [])];
}

/** Values back from saved lines, falling back to what the order already knows (Zoho site facts, contact numbers). */
export function fromLines(lines: string[], order: Pick<Order, "site" | "pocPhone">): { values: ChecklistValues; notes: string; signed: boolean } {
  const values: ChecklistValues = {};
  const notes: string[] = [];
  let signed = false;
  for (const line of lines) {
    if (line === SIGN_OFF) { signed = true; continue; }
    const item = ALL_ITEMS.find((i) => line.startsWith(prefix(i) + ": "));
    if (!item) { notes.push(line); continue; }
    const [value, ...rest] = line.slice(prefix(item).length + 2).split(" · ");
    values[item.key] = { value: value === "—" ? "" : value, remark: rest.join(" · ") };
  }
  const known: Record<string, string | number | undefined> = { "1.floor": order.site?.floor, "1.map": order.site?.map, "1.contact": order.site?.inChargePhone ?? order.pocPhone };
  for (const [key, v] of Object.entries(known)) if (!values[key]?.value && v != null && v !== "") values[key] = { value: String(v), remark: values[key]?.remark ?? "" };
  return { values, notes: notes.join("\n"), signed };
}

/** Labels of required items still empty. */
export function missing(values: ChecklistValues): string[] {
  return ALL_ITEMS.filter((i) => i.required && !(values[i.key]?.value ?? "").trim()).map((i) => i.label);
}

/** How many items have an answer, for the progress line. */
export const answered = (values: ChecklistValues) => ALL_ITEMS.filter((i) => (values[i.key]?.value ?? "").trim()).length;
