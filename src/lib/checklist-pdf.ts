import type { Order, Visit } from "@/types/sunroof";
import { formatDay } from "./dates";
import { MEASUREMENT_CHECKLIST, type ChecklistValues } from "./measurement-checklist";

/**
 * The filled Site Measurement Requirements Checklist as a PDF in the owner's layout (17 Nov 2026): title block,
 * 1 Basic site information, 2 Process notes, 3 Site access table (S.No / Parameter / Actual reading / Remarks),
 * 4–10 checklist tables (S.No / Item / Status Y/N/NA / Remarks), 11 Designer coordination, 12 Objective,
 * 13 Sign-off, 14 Rough sketch (the uploaded sketches are listed; they stay in the CRM).
 * Built in the browser with jsPDF, loaded only when someone presses Download.
 */
export type ChecklistPdfInput = {
  order: Order;
  visit: Visit;
  values: ChecklistValues;
  notes: string;
  signed: boolean;
  worker?: string;
  designer?: string;
  files: { kind: string; filename: string }[];
};

const NAVY: [number, number, number] = [31, 56, 100];
/** Section titles exactly as in the owner's PDF. */
const PDF_TITLES: Record<string, string> = {
  "4": "4. Ceiling & Structural Details", "5": "5. Flooring & FFL Confirmation", "6": "6. Special Site Considerations",
  "7": "7. Drawing & Layout Requirements", "8": "8. Site Photos & Videos", "9": "9. General Site Condition Checklist",
  "10": "10. Mandatory Site Documentation",
};
const value = (v: ChecklistValues, key: string) => v[key]?.value?.trim() || "";
const remark = (v: ChecklistValues, key: string) => v[key]?.remark?.trim() || "";

/** Save the PDF in the browser. */
export async function downloadChecklistPdf(input: ChecklistPdfInput) {
  const doc = await buildChecklistPdf(input);
  doc.save(`Site-measurement-checklist-${input.order.reference || input.order.id}.pdf`.replace(/[^\w.-]+/g, "-"));
}

/** The PDF document itself (separate so it can be tested). */
export async function buildChecklistPdf(input: ChecklistPdfInput) {
  const [{ jsPDF }, { default: autoTable }] = await Promise.all([import("jspdf"), import("jspdf-autotable")]);
  const { order: o, visit: v, values, notes, signed, worker, designer, files } = input;
  const doc = new jsPDF({ unit: "mm", format: "a4" });
  const left = 18;
  const width = 210 - left * 2;
  let y = 20;

  const heading = (text: string) => {
    if (y > 260) { doc.addPage(); y = 20; }
    doc.setFont("times", "bold").setFontSize(13).setTextColor(...NAVY).text(text, left, y);
    doc.setDrawColor(...NAVY).setLineWidth(0.3).line(left, y + 1.5, left + width, y + 1.5);
    y += 6;
  };
  const table = (head: string[], body: (string | { content: string; styles?: object })[][], widths: number[]) => {
    autoTable(doc, {
      startY: y, head: [head], body, margin: { left, right: left }, theme: "grid",
      styles: { font: "times", fontSize: 9.5, cellPadding: 1.8, lineColor: [60, 60, 60], lineWidth: 0.2, textColor: [20, 20, 20], valign: "middle" },
      headStyles: { fillColor: NAVY, textColor: 255, fontStyle: "bold" },
      alternateRowStyles: { fillColor: [242, 242, 242] },
      columnStyles: Object.fromEntries(widths.map((w, i) => [i, { cellWidth: w }])),
    });
    y = (doc as unknown as { lastAutoTable: { finalY: number } }).lastAutoTable.finalY + 7;
  };
  const bullets = (lines: string[]) => {
    doc.setFont("times", "normal").setFontSize(10).setTextColor(20, 20, 20);
    for (const line of lines) {
      const wrapped = doc.splitTextToSize(line, width - 6) as string[];
      if (y + wrapped.length * 4.6 > 280) { doc.addPage(); y = 20; }
      doc.text("•", left + 1, y);
      doc.text(wrapped, left + 5, y);
      y += wrapped.length * 4.6 + 0.8;
    }
    y += 3;
  };

  // Title block
  doc.setFont("times", "bold").setFontSize(20).setTextColor(...NAVY).text("SUNROOOF", 105, y, { align: "center" });
  y += 8;
  doc.setFontSize(14).setTextColor(20, 20, 20).text("Site Measurement Requirements Checklist", 105, y, { align: "center" });
  y += 6;
  doc.setFont("times", "italic").setFontSize(10).setTextColor(90, 90, 90).text("For Installation Managers (IM) / Site Team — Pre-Installation Site Visit", 105, y, { align: "center" });
  y += 9;

  heading("1. Basic Site Information");
  const address = [o.shippingAddress, o.city, o.state].filter(Boolean).join(", ");
  table(["Field", "Details"], [
    ["Date of Site Visit", formatDay(v.start)],
    ["Client Name", `${o.client} (${o.reference})`],
    ["Area / Location Name", o.city || o.location || ""],
    ["Floor Number", value(values, "1.floor")],
    ["Complete Site Address", address],
    ["Google Maps Location", value(values, "1.map")],
    ["IM / Site Team Member Name", worker || ""],
    ["Designer Name (ZOHO)", designer || ""],
    ["Contact Number (Site Contact)", value(values, "1.contact")],
  ], [62, width - 62]);

  heading("2. Process Notes");
  bullets([
    "Drawings are not available at this stage. IM / Site Team to take all measurements at site and prepare a rough sketch (see Rough Sketch section).",
    "Checklist to be filled on site and submitted along with the rough sketch, site photos and videos.",
    "Designer to use this checklist, sketch, photos and videos to prepare the formal Drawing, and enter details into ZOHO.",
    "Quote / Cost is subject to variation as per actual site conditions recorded below.",
    "Pre-drawings, where available, must be shared and approved before final measurements are taken.",
  ]);

  heading("3. Site Access & Logistics Conditions");
  const access = MEASUREMENT_CHECKLIST.find((s) => s.key === "3")!.items;
  const row = (letter: string, key: string, label: string, hint = "") =>
    [letter, { content: hint ? `${label}\n${hint}` : label }, value(values, key), remark(values, key)];
  table(["S.No", "Parameter", "Actual / Site Reading", "Remarks"], [
    row("A", "3.A", access[0].label, access[0].hint),
    row("B", "3.B", access[1].label, access[1].hint),
    row("C", "1.floor", "Floor Number", "Record the floor on which installation is to be carried out."),
    row("D", "3.D", access[2].label, access[2].hint),
    row("E", "3.E", access[3].label, access[3].hint),
  ], [12, 70, 42, width - 124]);

  const uploaded = (kind: string) => files.filter((f) => f.kind === kind).length;
  for (const section of MEASUREMENT_CHECKLIST.filter((s) => Number(s.key) >= 4)) {
    heading(PDF_TITLES[section.key] ?? section.title);
    const rows = section.items.map((item) => [item.key.split(".")[1], item.label, value(values, item.key) || "", remark(values, item.key)]);
    if (section.key === "10") {
      rows.unshift(
        ["1", "Site images attached (compulsory)", uploaded("photo") ? "Y" : "N", uploaded("photo") ? `${uploaded("photo")} in the CRM` : ""],
        ["2", "Site videos attached (compulsory)", uploaded("video") ? "Y" : "N", uploaded("video") ? `${uploaded("video")} in the CRM` : ""],
      );
    }
    table(["S.No", "Checklist Item", "Status (Y/N/NA)", "Remarks"], rows, [12, 92, 24, width - 128]);
  }

  if (notes.trim()) {
    heading("Other Notes");
    bullets(notes.split("\n").map((l) => l.trim()).filter(Boolean));
  }

  heading("11. Designer Coordination");
  bullets([
    "All required site details shared with the Designer before finalizing measurements.",
    "Any missing information or site discrepancy informed immediately for accurate design and execution.",
  ]);

  heading("12. Objective");
  doc.setFont("times", "normal").setFontSize(10).setTextColor(20, 20, 20);
  const objective = doc.splitTextToSize("The above details are mandatory to ensure accurate measurements, proper coordination and smooth execution at site, so that the Designer receives complete and accurate information for preparing the final SUNROOOF design and drawings.", width) as string[];
  doc.text(objective, left, y);
  y += objective.length * 4.6 + 6;

  heading("13. Sign-Off");
  doc.setFont("times", "normal").setFontSize(10).setTextColor(20, 20, 20);
  const confirm = doc.splitTextToSize("I confirm the above information has been captured accurately at site and is submitted along with the rough sketch, photos and videos for Designer / ZOHO entry.", width) as string[];
  doc.text(confirm, left, y);
  y += confirm.length * 4.6 + 4;
  doc.text(`IM / Site Team Name: ${worker || "________________"}`, left, y);
  doc.text(`Confirmed in the CRM: ${signed ? "Yes" : "No"}`, left + 100, y);
  y += 6;
  doc.text(`Date: ${v.submittedAt ? formatDay(v.submittedAt) : formatDay(new Date().toISOString())}`, left, y);
  doc.text(`Designer Received By (ZOHO Entry): ${v.status === "approved" ? designer || "" : "________________"}`, left + 100, y);
  y += 10;

  heading("14. Rough Sketch");
  bullets([
    "Mark overall length, width and height of the roof/installation area.",
    "Mark location of obstructions (columns, beams, AC units, water tanks, pipes, cables, etc.) with approximate distances.",
    "Mark North direction / orientation if known.",
    "Mark entry/access point, staircase and lift location relative to the installation area.",
  ]);
  const sketches = files.filter((f) => f.kind === "drawing");
  doc.setFont("times", "italic").setFontSize(10).setTextColor(70, 70, 70)
    .text(sketches.length ? `Rough sketch uploaded in the CRM: ${sketches.length} file${sketches.length === 1 ? "" : "s"}.` : "No rough sketch uploaded yet.", left, y);

  const pages = doc.getNumberOfPages();
  for (let i = 1; i <= pages; i++) {
    doc.setPage(i);
    doc.setFont("times", "italic").setFontSize(8).setTextColor(120, 120, 120);
    doc.text("SUNROOOF — Site Measurement Requirements Checklist", 210 - left, 10, { align: "right" });
    doc.setDrawColor(200, 200, 200).setLineWidth(0.2).line(left, 11.5, 210 - left, 11.5);
    doc.text(`Page ${i} of ${pages}`, 105, 290, { align: "center" });
  }
  return doc;
}
