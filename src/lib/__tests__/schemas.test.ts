import { describe, expect, it } from "vitest";
import {
  bookingSchema,
  clientDecisionSchema,
  factoryActionSchema,
  keyDatesSchema,
  membershipSchema,
  receiptReviewSchema,
  receiptSchema,
  rescheduleSchema,
  submitVisitSchema,
  taskReportSchema,
  uploadType,
} from "../schemas/sunroof";

const msg = (r: { success: boolean; error?: { issues: { message: string }[] } }) => r.error?.issues.map((i) => i.message) ?? [];

describe("schemas mirror backend/sunroof.py rules", () => {
  it("receipt: positive integer paise, reference required, three milestones", () => {
    expect(receiptSchema.safeParse({ amount: 15_000_000, milestone: "rafter", reference: "UTR1" }).success).toBe(true);
    expect(receiptSchema.safeParse({ amount: 0, milestone: "production", reference: "x" }).success).toBe(false);
    expect(receiptSchema.safeParse({ amount: 10.5, milestone: "production", reference: "x" }).success).toBe(false);
    expect(receiptSchema.safeParse({ amount: 100, milestone: "booking", reference: "x" }).success).toBe(false);
    expect(msg(receiptSchema.safeParse({ amount: 100, milestone: "production", reference: " " }))[0]).toMatch(/reference/);
  });

  it("rejections need a reason; approvals do not", () => {
    expect(receiptReviewSchema.safeParse({ approve: true }).success).toBe(true);
    expect(msg(receiptReviewSchema.safeParse({ approve: false, reason: "" }))).toEqual(["A rejection reason is mandatory."]);
    expect(clientDecisionSchema.safeParse({ approve: false, reason: "Change the colour" }).success).toBe(true);
    expect(taskReportSchema.safeParse({ status: "not_done", note: "" }).success).toBe(false);
  });

  it("factory: issue and resolve need a note; QC fail needs repair or replace", () => {
    expect(factoryActionSchema.safeParse({ action: "start" }).success).toBe(true);
    expect(factoryActionSchema.safeParse({ action: "issue" }).success).toBe(false);
    expect(factoryActionSchema.safeParse({ action: "resolve", issueId: "i1" }).success).toBe(false);
    expect(factoryActionSchema.safeParse({ action: "resolve", issueId: "i1", reason: "Fixed" }).success).toBe(true);
    expect(factoryActionSchema.safeParse({ action: "qc_fail", reason: "Finish" }).success).toBe(false);
    expect(factoryActionSchema.safeParse({ action: "qc_fail", reason: "Finish", remedy: "repair" }).success).toBe(true);
  });

  it("visits: booking needs a date and slot; reschedule needs who and why; submit needs checklist and files", () => {
    expect(bookingSchema.safeParse({ workerId: "w1", date: "2026-11-20", slot: 1 }).success).toBe(true);
    expect(bookingSchema.safeParse({ workerId: "w1", date: "2026-11-20" }).success).toBe(false);
    expect(bookingSchema.safeParse({ workerId: "w1", date: "2026-11-20", slot: 3 }).success).toBe(false);
    expect(rescheduleSchema.safeParse({ action: "reschedule", date: "2026-11-21", slot: 0, contact: "", reason: "Client away" }).success).toBe(false);
    expect(submitVisitSchema.safeParse({ action: "submit", checklist: [], documents: ["a", "b"] }).success).toBe(false);
  });

  it("dates: only what is sent; null clears", () => {
    expect(keyDatesSchema.parse({ rafterDispatch: "2026-12-10" })).toEqual({ rafterDispatch: "2026-12-10" });
    expect(keyDatesSchema.parse({ inauguration: null })).toEqual({ inauguration: null });
    expect(keyDatesSchema.safeParse({ requiredDispatch: "10/12/2026" }).success).toBe(false);
  });

  it("members: designers and measurement logins need a staff record", () => {
    expect(membershipSchema.safeParse({ userId: "u", department: "design", staffId: "" }).success).toBe(false);
    expect(membershipSchema.safeParse({ userId: "u", department: "accounts", staffId: "" }).success).toBe(true);
  });
});

describe("uploadType", () => {
  it("gives .dwg the type the backend accepts even when the browser gives none", () => {
    expect(uploadType("cad", { name: "Kitchen.DWG", size: 10 })).toEqual({ type: "application/acad" });
    expect(uploadType("photo", { name: "site.pdf", size: 10 })).toHaveProperty("error");
    expect(uploadType("client_pdf", { name: "v1.pdf", size: 21 * 1024 * 1024 })).toEqual({ error: "Use a file up to 20 MB." });
  });
});

describe("amount messages (zod 4)", () => {
  it("says what is wrong: missing or not a number", async () => {
    const { staffUpdateSchema } = await import("../schemas/sunroof");
    const shape = (staffUpdateSchema as unknown as { shape: Record<string, { safeParse: (v: unknown) => { success: boolean; error?: { issues: { message: string }[] } } }> }).shape;
    const target = shape.target;
    expect(target.safeParse("ten").error?.issues[0].message).toBe("Enter a valid monthly target.");
    expect(target.safeParse(100).success).toBe(true);
  });
});
