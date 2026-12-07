/**
 * Data the FastAPI backend sends, as built by backend/sunroof.py `project()` (GET /api/sunroof/workspace and
 * every write). Money is integer paise. Dates are ISO strings: date-only "YYYY-MM-DD", times with offset.
 */
export type Department = "design" | "design-head" | "measurement" | "accounts" | "factory" | "sales-head" | "sales-manager";
export type Access = Department | "admin" | "observer";
export type Milestone = "production" | "rafter" | "dispatch";
export type Part = "rafter" | "console";

export type Presence = { date: string; available: boolean; at: string };

export type Designer = {
  id: string;
  name: string;
  location: string;
  payGrade?: string;
  skills?: Partial<Record<SkillKey, number>>;
  skillNotes?: string;
  capacity?: number;
  presence?: Presence;
  available?: boolean;
  load?: number;
  /** Only sent to the Design Head and admins. */
  target?: number;
  monthAssigned?: number;
  monthTarget?: number;
};
export type SkillKey = "geography" | "workload" | "residential" | "commercial" | "propertySize" | "normalClient" | "celebrity" | "hni";

export type Worker = {
  id: string;
  name: string;
  location: string;
  kind: "executive" | "installation_manager";
  region?: "Delhi NCR" | "Mumbai" | "";
  /** States and cities an installation manager covers (owner's meeting, 17 Nov 2026). */
  areas?: string[];
  /** False once taken off the team: kept on old visits, hidden from every picker. */
  active?: boolean;
  presence?: Presence;
  available?: boolean;
};

export type VisitStatus = "pending" | "confirmed" | "departed" | "arrived" | "submitted" | "corrections" | "approved" | "rejected";
export type Visit = {
  id: string;
  kind: "measurement" | "pdi";
  workerId: string;
  start: string;
  end: string;
  status: VisitStatus | (string & {});
  reason?: string;
  reviewNote?: string;
  reschedules?: number;
  flagged?: boolean;
  log?: { at: string; by: string; from: string; to: string; contact: string; reason: string }[];
  bookedAt?: string;
  confirmedAt?: string;
  departedAt?: string;
  arrivedAt?: string;
  reviewedAt?: string;
  rejectedAt?: string;
  lateMinutes?: number;
  arrivalLocation?: [number, number];
  submittedAt?: string;
  checklist: string[];
  documents: string[];
};

export type DocumentKind = "drawing" | "photo" | "video" | "cad" | "client_pdf";
export type OrderDocument = { id: string; kind: DocumentKind | (string & {}); filename: string; visitId: string; mime?: string };

export type Receipt = {
  id: string;
  amount: number;
  milestone: Milestone;
  reference: string;
  status: "requested" | "confirmed" | "rejected" | (string & {});
  date?: string | null;
  submittedAt?: string;
  destination?: "bank" | "management" | null;
  mode?: string | null;
  notes?: string;
  reason?: string;
  reviewedAt?: string;
  reviewedBy?: string;
};

export type Gate = { due: number | null; received: number; pending: number; balance: number | null };
export type CashFlow = {
  received: number;
  beforeDesign?: number;
  pending: number;
  bank: number;
  management: number;
  unclassified: number;
  production: Gate;
  rafter?: Gate;
  dispatch: Gate;
  /** CRM-CLAUDE's split, once OBV and bank % are set (paise). */
  split?: MoneySplit;
  bankDue?: number;
  managementDue?: number;
  ledger?: { name: string; percent: number; amount: number; paid: number; due: number }[];
};

export type MoneySplit = {
  obv: number; bankPct: number; faPct: number; archPct: number;
  bankBase: number; gst: number; bank: number;
  managementDiscount: number; freeAccessories: number; management: number;
  total: number; successFees: number; net: number;
};

export type Share = {
  link: string;
  email: string;
  sentAt: string;
  sentBy?: string;
  expires: string;
  whatsapp: string;
  whatsappWeb: string;
  mail: string;
  used?: string;
  hash?: string;
};
export type DrawingVersion = {
  version: number;
  cad: string;
  pdf: string;
  note: string;
  status: "awaiting_head" | "ready" | "approved" | "rejected" | "returned";
  submittedAt: string;
  headNote?: string;
  headAt?: string;
  clientReason?: string;
  decidedAt?: string;
  decidedBy?: string;
  /** Only sent to Design and the Design Head. */
  share?: Share | null;
};

export type KeyDates = {
  requiredDispatch?: string | null;
  rafterDispatch?: string | null;
  consoleDispatch?: string | null;
  rafterInstallation?: string | null;
  consoleInstallation?: string | null;
  /** Tentative puja / handover date. */
  inauguration?: string | null;
};

export type FactoryIssue = {
  id: string;
  text: string;
  at?: string;
  status: "open" | "resolved" | (string & {});
  resolution?: string;
  resolvedAt?: string;
  resolvedBy?: string;
};
export type QcResult = { at: string; passed: boolean; reason?: string; remedy?: "repair" | "replace" | null };
export type DispatchPart = { status?: "requested" | "ready" | "dispatched"; at?: string; readyAt?: string; dispatchedAt?: string };

export type StageInfo = { key: string; label: string; owner: string; detail: string; step: number; of: number };

export type TaskReport = { status: "done" | "not_done"; note: string; at: string; by: string };
export type OrderTask = {
  id: string;
  key: string;
  title: string;
  to: string;
  due?: string | null;
  by?: string;
  byId?: string;
  byKey?: string;
  since?: string;
  report?: TaskReport | null;
  closedAt?: string | null;
  closedBy?: string | null;
};

export type Order = {
  id: string;
  reference: string;
  client: string;
  location: string;
  squareFeet: number;
  designerId: string;
  models: { code: string; quantity: number }[];
  /** Coarse server stage: assignment, measurement, drawings, handover, production, qc, packing, dispatch, dispatched. */
  stage: string;
  createdAt: string;
  history: { at: string; by: string; text: string }[];
  rev?: number;
  source?: string;
  aliases?: string[];
  customerId?: string;
  projectId?: string;
  opportunityId?: string;
  parentId?: string;
  area?: string;
  shipWithParent?: boolean;
  assignedAt?: string | null;
  // client and site
  email?: string;
  phone?: string;
  shippingAddress?: string;
  city?: string;
  state?: string;
  country?: string;
  architect?: string;
  poc?: string;
  pocPhone?: string;
  billingName?: string;
  // profile
  clientType?: "normal" | "hni" | "celebrity";
  projectType?: "residential" | "commercial";
  complex?: boolean;
  // workflow
  visits?: Visit[];
  documents?: OrderDocument[];
  drawings?: DrawingVersion[];
  designStartedAt?: string;
  clientApproved?: boolean;
  pdiRequired?: boolean;
  pdiApproved?: boolean;
  handedOverAt?: string;
  factoryAccepted?: string;
  productionStartedAt?: string;
  productionCompletedAt?: string;
  qcPassedAt?: string;
  packedAt?: string;
  qc?: QcResult[];
  issues?: FactoryIssue[];
  dispatch?: Partial<Record<Part, DispatchPart>>;
  dates?: KeyDates;
  /** When the 30-minute auto-assign runs if the Design Head has not assigned a designer (backend sweep). */
  assignBy?: string;
  assignStuck?: string;
  /** Measurement asked the designer for missing site or client details; answered when the designer updates them. */
  siteAsk?: { items: string[]; note: string; at: string; by: string; answeredAt: string | null } | null;
  /** Site facts brought in from Zoho (scripts/sunrooof_zoho_import.py); prefill the measurement checklist. */
  site?: { floor?: string; areas?: number | string; measurements?: string; map?: string; inChargePhone?: string };
  // money (absent for Measurement; Factory gets totals only)
  value?: number;
  plan?: "SM" | "AVP" | "Founder" | "Custom";
  receivedBeforeDesign?: number;
  obv?: number;
  bankPct?: number;
  faPct?: number;
  archPct?: number;
  receipts?: Receipt[];
  dues?: Partial<Record<Milestone | (string & {}), number>>;
  cashFlow?: CashFlow;
  balances?: Partial<Record<Milestone | (string & {}), number | null>>;
  // computed by the server
  stageInfo?: StageInfo;
  journey?: string;
  gaps?: string[];
  search?: string;
  partCodes?: Partial<Record<Part, string>>;
  task?: OrderTask | null;
};

export type StaffDirectory = {
  fetchedAt: string;
  people: { id: string; name: string; group: string; sourceRole: string; status: string; note?: string }[];
  visitNames: string[];
};

export type Notice = {
  id: string;
  to?: string;
  orderId: string;
  reference: string;
  text: string;
  at: string;
  column: "work" | "payments";
  unread: boolean;
};

export type TaskRow = {
  id: string;
  orderId: string;
  reference: string;
  client: string;
  title: string;
  to: string;
  by: string;
  since: string;
  due?: string | null;
  overdue: boolean;
  report?: TaskReport | null;
  closedAt?: string | null;
  closedBy?: string | null;
  /** Whole days past the due date (kept on closed tasks for the probability matrix). */
  lateDays?: number;
};

export type Allocation = { monthlyTarget: number; minimumSkill: number; largeSquareFeet: number | null };

export type Workspace = {
  revision: number;
  writable: boolean;
  department: Department | (string & {});
  access: Access | (string & {});
  staffId: string;
  departments: string[];
  demo: boolean;
  orders: Order[];
  designers: Designer[];
  workers: Worker[];
  availability: { workerId: string; start: string; end: string }[];
  directory?: StaffDirectory;
  stages?: { key: string; label: string; owner: string }[];
  slots?: [string, string][];
  /** Only for the Design Head, admins and observers (null for other teams). */
  allocation?: Allocation | null;
  notifications?: Notice[];
  tasks?: { toMe: TaskRow[]; byMe: TaskRow[]; done: TaskRow[] };
};

/** GET /api/sunroof/calendar: every visit person's three daily slots; the people who should go come first. */
export type SlotState = "free" | "busy" | "past";
export type CalendarPerson = {
  workerId: string;
  name: string;
  kind: Worker["kind"];
  location: string;
  region: string;
  /** In the order's region team (or the nearest Installation Managers). */
  suggested: boolean;
  nearby: boolean;
  available: boolean;
  days: { date: string; slots: SlotState[] }[];
};
export type Calendar = {
  slots: [string, string][];
  people: CalendarPerson[];
  suggestion: { workerId: string; date: string; slot: number } | null;
};

/** GET /api/sunroof/orders/{id}/designer-ranking (sunroof_rules.rank_designers): best first. */
export type RankedDesigner = {
  designerId: string;
  name: string;
  /** Sum and lowest of the scores for the skills this order needs (`traits`). */
  skill: number;
  lowest: number;
  eligible: boolean;
  /** Paise assigned this month, the monthly target, and the room left. */
  assigned: number;
  target: number;
  room: number;
  load: number;
  available: boolean;
  traits: SkillKey[];
};
export type DesignerRanking = { ranking: RankedDesigner[] };

/** GET /api/auth/me */
export type Me = { id: string; email?: string | null; role: "admin" | "reader" | "assigned"; active?: number; mfa_enrollment_required?: boolean; sessionExpiresAt?: number };
