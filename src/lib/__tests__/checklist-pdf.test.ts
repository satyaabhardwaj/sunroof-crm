import { writeFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { buildChecklistPdf } from "@/lib/checklist-pdf";
import type { Order, Visit } from "@/types/sunroof";

describe("checklist PDF in the owner's layout", () => {
  it("builds every section with the answers", async () => {
    const order = { id: "o1", reference: "SR-1005", client: "Esha Bose", city: "Gurugram", state: "Haryana", shippingAddress: "12 Sample Road", location: "Gurugram", documents: [{ id: "a", kind: "photo", filename: "a.jpg", visitId: "v1" }, { id: "b", kind: "video", filename: "b.mp4", visitId: "v1" }] } as unknown as Order;
    const visit = { id: "v1", kind: "measurement", workerId: "w", start: "2026-11-17T10:00:00+05:30", end: "", status: "submitted", submittedAt: "2026-11-17T12:00:00+05:30", checklist: [], documents: [] } as unknown as Visit;
    const doc = await buildChecklistPdf({
      order, visit, worker: "Rahul", designer: "Amisha", signed: true, notes: "Parapet 3 ft",
      values: { "1.floor": { value: "Terrace", remark: "" }, "1.map": { value: "https://maps.app.goo.gl/x", remark: "" }, "3.A": { value: "22 ft", remark: "Lane" }, "4.1": { value: "Y", remark: "2.1 m" } },
      files: [{ kind: "photo", filename: "a.jpg" }, { kind: "video", filename: "b.mp4" }],
    });
    const pdf = doc.output();
    if (process.env.CHECKLIST_PDF_OUT) writeFileSync(process.env.CHECKLIST_PDF_OUT, Buffer.from(doc.output("arraybuffer")));
    expect(doc.getNumberOfPages()).toBeGreaterThanOrEqual(3);
    for (const text of ["Site Measurement Requirements Checklist", "1. Basic Site Information", "3. Site Access", "4. Ceiling & Structural Details", "9. General Site Condition Checklist", "10. Mandatory Site Documentation", "13. Sign-Off", "14. Rough Sketch", "Esha Bose", "Terrace", "22 ft", "Rahul"])
      expect(pdf).toContain(text);
  });
});
