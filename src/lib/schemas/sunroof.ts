import { z } from "zod";

/**
 * Form schemas mirroring the Pydantic input models in backend/sunroof.py (lines ~29-160).
 * Same limits and the same "required when" rules, so the form shows the problem before the server does.
 * `revision` is not part of any schema: the mutation helper adds it from the cached workspace.
 * Money fields are integer paise (use <MoneyInput>, which already converts rupees).
 */

const text = (max: number) => z.string().trim().max(max, `Keep it under ${max} characters.`);
const required = (max: number, message = "Required.") => text(max).min(1, message);
const optionalText = (max: number) => text(max).optional();
const paise = (label = "Amount") =>
  z
    .number({ error: (issue) => (issue.input === undefined ? `Enter the ${label.toLowerCase()}.` : `Enter a valid ${label.toLowerCase()}.`) })
    .int("Use whole paise.")
    .max(100_000_000_000, `${label} is too large.`);
const isoDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Choose a date.");
const email = z
  .string()
  .trim()
  .max(200)
  .regex(/^$|^[^@\s]+@[^@\s]+\.[^@\s]+$/, "Enter a valid email address.");

/** Needs a reason when rejecting (backend: "A reason is required" / "Explain ..."). */
const decision = (reasonMessage: string) =>
  z
    .object({ approve: z.boolean(), reason: text(2000).default("") })
    .refine((v) => v.approve || v.reason.length > 0, { path: ["reason"], message: reasonMessage });

// ---------------------------------------------------------------- people and allocation (Design Head)

export const newDesignerSchema = z.object({
  name: required(120, "Enter the designer's name."),
  location: required(160, "Enter where they are based."),
  payGrade: text(80).default(""),
});

export const newWorkerSchema = z.object({
  name: required(120, "Enter the person's name."),
  location: required(160, "Enter where they are based."),
  kind: z.enum(["executive", "installation_manager"]),
  region: z.enum(["Delhi NCR", "Mumbai", ""]).default(""),
});

export const SKILLS = ["geography", "workload", "residential", "commercial", "propertySize", "normalClient", "celebrity", "hni"] as const;
export const SKILL_LABEL: Record<(typeof SKILLS)[number], string> = {
  geography: "Geography",
  workload: "Workload handling",
  residential: "Residential",
  commercial: "Commercial",
  propertySize: "Property size",
  normalClient: "Normal client",
  celebrity: "Celebrity client",
  hni: "HNI client",
};

export const staffUpdateSchema = z.object({
  location: optionalText(160),
  capacity: z.number().int().min(1).max(200).nullable().optional(),
  target: paise("Monthly target").positive("Enter a target above zero.").optional(),
  region: z.enum(["Delhi NCR", "Mumbai", ""]).optional(),
  skills: z.record(z.enum(SKILLS), z.number().int().min(0, "Rate from 0 to 5.").max(5, "Rate from 0 to 5.")).optional(),
});

export const presenceSchema = z.object({ available: z.boolean(), staffId: text(100).default("") });

export const allocationSchema = z.object({
  monthlyTarget: paise("Monthly target").positive("Enter a target above zero."),
  minimumSkill: z.number().int().min(0).max(5),
  largeSquareFeet: z.number().int().min(1).max(1_000_000).nullable().default(null),
});

export const membershipSchema = z
  .object({
    userId: required(100, "Choose the login."),
    department: z.enum(["design", "design-head", "measurement", "accounts", "factory"]),
    staffId: text(100).default(""),
  })
  .refine((v) => !["design", "measurement"].includes(v.department) || v.staffId.length > 0, {
    path: ["staffId"],
    message: "Choose the staff record for this login.",
  });

export const assignmentSchema = z.object({ designerId: required(80, "Choose a designer.") });

// ---------------------------------------------------------------- order details (Design)

export const contactSchema = z.object({
  email: email.optional(),
  phone: optionalText(40),
  shippingAddress: optionalText(1000),
  city: optionalText(120),
  state: optionalText(120),
  country: optionalText(120),
  architect: optionalText(160),
  poc: optionalText(160),
  pocPhone: optionalText(40),
  billingName: optionalText(160),
});

export const profileSchema = z.object({
  clientType: z.enum(["normal", "hni", "celebrity"]).optional(),
  projectType: z.enum(["residential", "commercial"]).optional(),
  complex: z.boolean().optional(),
  country: optionalText(120),
  squareFeet: z.number().int().min(0).max(10_000_000).optional(),
});

export const areaSchema = z.object({
  name: required(120, "Name the area, for example Terrace."),
  models: z
    .array(z.object({ code: required(80, "Enter the model code."), quantity: z.number().int().min(1, "At least 1.").max(10000) }))
    .max(100)
    .default([]),
  value: paise("Value").min(0).nullable().default(null),
  shipWithParent: z.boolean().default(true),
});

/** Dates are sent only when present in the form; null clears a date (backend keeps unsent dates). */
export const keyDatesSchema = z.object({
  requiredDispatch: isoDate.nullable().optional(),
  rafterDispatch: isoDate.nullable().optional(),
  consoleDispatch: isoDate.nullable().optional(),
  rafterInstallation: isoDate.nullable().optional(),
  consoleInstallation: isoDate.nullable().optional(),
  inauguration: isoDate.nullable().optional(),
});
export const factoryDateSchema = z.object({ requiredDispatch: isoDate });

// ---------------------------------------------------------------- money (Design submits, Accounts decides)

export const MODES = ["Bank transfer", "UPI", "Cheque", "PDC", "Cash", "Card", "Other"] as const;
export const MILESTONE_LABEL: Record<string, string> = { booking: "Booking", production: "Production", rafter: "Rafter dispatch", dispatch: "Console dispatch" };

export const receiptSchema = z.object({
  amount: paise().positive("Enter an amount above zero."),
  milestone: z.enum(["production", "rafter", "dispatch"]),
  reference: required(160, "Enter the payment reference (UTR, cheque number…)."),
  date: isoDate.nullable().optional(),
  destination: z.enum(["bank", "management"]).nullable().optional(),
  mode: z.enum(MODES).nullable().optional(),
});

export const receiptReviewSchema = z
  .object({ approve: z.boolean(), reason: text(2000).default(""), notes: text(2000).default("") })
  .refine((v) => v.approve || v.reason.length > 0, { path: ["reason"], message: "A rejection reason is mandatory." });

export const moneySchema = z.object({
  value: paise("Order value").min(0).optional(),
  plan: z.enum(["SM", "AVP", "Founder", "Custom"]).optional(),
  receivedBeforeDesign: paise("Received before Design").min(0).optional(),
  obv: paise("Offer basic value").min(0).optional(),
  bankPct: z.number().min(0).max(100).optional(),
  faPct: z.number().min(0).max(100).optional(),
  archPct: z.number().min(0).max(100).optional(),
});

// ---------------------------------------------------------------- visits (Design books, Measurement works)

export const bookingSchema = z
  .object({
    workerId: required(80, "Choose who goes."),
    date: isoDate.optional(),
    slot: z.number().int().min(0).max(2).optional(),
    slots: z.number().int().min(1).max(3).default(1),
    start: z.string().datetime({ offset: true }).optional(),
    end: z.string().datetime({ offset: true }).optional(),
    kind: z.enum(["measurement", "pdi"]).default("measurement"),
  })
  .refine((v) => (v.date && v.slot != null) || (v.start && v.end), { path: ["slot"], message: "Choose a date and slot." });

export const autoBookingSchema = z.object({ kind: z.enum(["measurement", "pdi"]).default("measurement") });

export const rescheduleSchema = z.object({
  action: z.literal("reschedule"),
  date: isoDate,
  slot: z.number().int().min(0).max(2),
  slots: z.number().int().min(1).max(3).default(1),
  contact: required(200, "Say who you spoke to."),
  reason: required(2000, "Say why the visit moves."),
});
export const declineVisitSchema = z.object({ action: z.literal("reject"), reason: required(2000, "A reason is required.") });
export const arriveSchema = z.object({
  action: z.literal("arrive"),
  latitude: z.number().min(-90).max(90).optional(),
  longitude: z.number().min(-180).max(180).optional(),
});
export const submitVisitSchema = z.object({
  action: z.literal("submit"),
  checklist: z.array(required(2000)).min(1, "Complete the measurement checklist.").max(100),
  documents: z.array(z.string()).min(3, "Upload the rough sketch, site photos and a site video before submitting.").max(100),
});
export const visitReviewSchema = decision("Explain the corrections needed.");

// ---------------------------------------------------------------- drawings and client approval

export const drawingVersionSchema = z.object({
  cad: required(80, "Upload a new CAD file."),
  pdf: required(80, "Upload a new client PDF."),
  note: text(2000).default(""),
});
export const headReviewSchema = decision("Explain what the designer must change.");
export const clientDecisionSchema = decision("Record the client's reason for rejecting.");
export const sendDrawingSchema = z.object({ email: email.default("") });
export const handoverSchema = z.object({ pdiRequired: z.boolean().default(false) });

// ---------------------------------------------------------------- factory and dispatch

export const factoryActionSchema = z
  .object({
    action: z.enum(["accept", "issue", "resolve", "start", "complete", "qc_pass", "qc_fail", "packed"]),
    reason: text(2000).default(""),
    remedy: z.enum(["repair", "replace"]).nullable().optional(),
    issueId: text(80).default(""),
  })
  .superRefine((v, ctx) => {
    if (v.action === "issue" && !v.reason) ctx.addIssue({ code: "custom", path: ["reason"], message: "Describe the issue." });
    if (v.action === "resolve" && !v.reason) ctx.addIssue({ code: "custom", path: ["reason"], message: "Say how the issue was resolved." });
    if (v.action === "resolve" && !v.issueId) ctx.addIssue({ code: "custom", path: ["issueId"], message: "Choose the issue." });
    if (v.action === "qc_fail" && !v.remedy) ctx.addIssue({ code: "custom", path: ["remedy"], message: "Choose repair or replace." });
    if (v.action === "qc_fail" && !v.reason) ctx.addIssue({ code: "custom", path: ["reason"], message: "Provide a reason." });
  });

export const dispatchActionSchema = z.object({
  part: z.enum(["rafter", "console"]),
  action: z.enum(["request", "ready", "dispatched"]),
  note: text(2000).default(""),
});

// ---------------------------------------------------------------- tasks and bell

export const taskReportSchema = z
  .object({ status: z.enum(["done", "not_done"]), note: text(2000).default("") })
  .refine((v) => v.status === "done" || v.note.length > 0, { path: ["note"], message: "Say why it is not done." });

export const hideNoticesSchema = z.object({
  ids: z.array(z.string()).max(500).default([]),
  column: z.enum(["work", "payments", ""]).default(""),
});

// ---------------------------------------------------------------- uploads

export const UPLOAD_LIMIT = 20 * 1024 * 1024;
export const VIDEO_LIMIT = 25 * 1024 * 1024;
export const UPLOAD_TYPES: Record<"drawing" | "photo" | "video" | "cad" | "client_pdf", Record<string, string>> = {
  drawing: { pdf: "application/pdf", png: "image/png", jpg: "image/jpeg", jpeg: "image/jpeg" },
  photo: { png: "image/png", jpg: "image/jpeg", jpeg: "image/jpeg" },
  video: { mp4: "video/mp4", mov: "video/quicktime" },
  cad: { dwg: "application/acad", pdf: "application/pdf" },
  client_pdf: { pdf: "application/pdf" },
};

/** The content type the backend accepts for this file, from its extension (browsers leave .dwg empty). */
export function uploadType(kind: keyof typeof UPLOAD_TYPES, file: { name: string; size: number }): { type: string } | { error: string } {
  const limit = kind === "video" ? VIDEO_LIMIT : UPLOAD_LIMIT;
  if (file.size <= 0 || file.size > limit) return { error: kind === "video" ? "Use a video up to 25 MB (record a shorter clip, or at 720p)." : "Use a file up to 20 MB." };
  const ext = file.name.split(".").pop()?.toLowerCase() ?? "";
  const type = UPLOAD_TYPES[kind][ext];
  if (!type) return { error: `Use ${Object.keys(UPLOAD_TYPES[kind]).join(", ").toUpperCase()} for this file.` };
  return { type };
}

export type ReceiptInput = z.infer<typeof receiptSchema>;
export type KeyDatesInput = z.infer<typeof keyDatesSchema>;
export type FactoryActionInput = z.infer<typeof factoryActionSchema>;
export type DispatchActionInput = z.infer<typeof dispatchActionSchema>;
export type BookingInput = z.infer<typeof bookingSchema>;
