declare const __CONFIG__: Record<string, unknown>;
/**
 * The artifact's built-in stand-in for the CRM's backend (8 Dec 2026, owner: "an artifact for Sameer and one for Faize,
 * working end to end"). Every call the sales pages make is answered here, in the browser, from the snapshot of the CRM
 * (tools/sales-artifact/snapshot.py) plus what the person does in the artifact. Their changes stay in their own browser
 * (localStorage); nothing reaches the CRM or Zoho. The rules follow the CRM's own (backend/sales_*.py) where it matters
 * to what the person sees: a stage move goes through its form, a closure opens an order with its payment plan, a payment
 * waits for the Sales Head, deleting goes to the bin, a sales manager sees only their own leads (and sets their Pipeline disposition).
 */
import type { AxiosAdapter, AxiosResponse, InternalAxiosRequestConfig } from "axios";

/* eslint-disable @typescript-eslint/no-explicit-any */
type Lead = Record<string, any> & { dealId: string };
export type Persona = { kind: "head" } | { kind: "sm"; sm: string };
type State = {
  leads: Record<string, Partial<Lead>>; added: Record<string, Lead[]>; hidden: string[];
  forms: Record<string, { quote?: any; plan?: any; closure?: any; closedAt?: string }>;
  events: Record<string, any[]>; gone: string[]; files: Record<string, any[]>; money: Record<string, any>;
  bin: any[]; edits: Record<string, string>; targets: Record<string, Record<string, number>>; n: number;
  changes: any[];
};

const fresh = (): State => ({ leads: {}, added: {}, hidden: [], forms: {}, events: {}, gone: [], files: {}, money: {}, bin: [], edits: {}, targets: {}, n: 0, changes: [] });

export function mockAdapter(snap: any, who: Persona): AxiosAdapter {
  const key = "sunrooof-artifact:" + (who.kind === "head" ? "sameer" : who.sm) + ":" + snap.built;
  let st: State = fresh();
  try {
    st = { ...fresh(), ...JSON.parse(localStorage.getItem(key) || "{}") };
  } catch {
    /* a private window: the session still works, nothing is kept */
  }
  const save = () => {
    try {
      localStorage.setItem(key, JSON.stringify(st));
    } catch {
      /* full or blocked: keep going in memory */
    }
  };
  const now = () => new Date().toISOString();
  const id = (p: string) => `${p}-${Date.now().toString(36)}-${(st.n++).toString(36)}`;
  const sheet0 = snap.sheet;
  const mine = (sm: string) => who.kind === "head" || who.sm === sm;

  /** Every lead as it is now: the snapshot, what was changed here, the clients added here, minus the bin. */
  function allLeads(): Lead[] {
    const out: Lead[] = [];
    for (const [sm, rows] of Object.entries<Lead[]>(sheet0.rows)) for (const x of rows) out.push({ ...x, ...st.leads[x.dealId], sm });
    for (const [sm, rows] of Object.entries(st.added)) for (const x of rows) out.push({ ...x, ...st.leads[x.dealId], sm });
    return out.filter((x) => !st.hidden.includes(x.dealId));
  }
  const lead = (dealId: string) => allLeads().find((x) => x.dealId === dealId && mine(x.sm));

  function sheet() {
    // Settings of the CRM as the copy was built (colours), over the snapshot's: a copy can get them without new data.
    const rows: Record<string, Lead[]> = {};
    for (const sm of Object.keys(sheet0.rows)) if (mine(sm)) rows[sm] = [];
    for (const x of allLeads()) if (rows[x.sm]) rows[x.sm].push(x);
    for (const k of Object.keys(rows)) rows[k] = rows[k].map(({ sm: _sm, ...x }) => x as Lead);
    const targets: Record<string, Record<string, number>> = {};
    for (const [sm, t] of Object.entries<Record<string, number>>(sheet0.targets)) if (mine(sm)) targets[sm] = { ...t, ...st.targets[sm] };
    // Achieved: the value of leads marked Closed in Pipeline disposition, in the month of their week of closure (the CRM's rule).
    const achieved: Record<string, Record<string, number>> = {};
    {
      for (const x of allLeads().filter((l) => mine(l.sm))) {
        const m = /FY(\d\d)\/\d\d.*\((\w+)\)/.exec(x.Closure_Week || "");
        if (x.Pipeline_Disposition !== "Closed" || !m) continue;
        const mi = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"].indexOf(m[2]) + 1;
        const month = `${2000 + +m[1] + (mi >= 4 ? 0 : 1)}-${String(mi).padStart(2, "0")}`;
        (achieved[x.sm] ||= {})[month] = (achieved[x.sm][month] || 0) + Number(x.Value || 0);
      }
    }
    return {
      ...sheet0, config: { ...sheet0.config, ...__CONFIG__ }, rows, targets, achieved, edits: who.kind === "head" ? { ...sheet0.edits, ...st.edits } : {},
      smIds: Object.fromEntries(Object.entries(sheet0.smIds).filter(([sm]) => mine(sm))),
      me: who.kind === "sm" ? who.sm : null, canEdit: who.kind === "head", pendingZoho: [], pushMode: "dry_run",
    };
  }

  /** A change made in this copy, for Recent changes (as backend/sales_changes.py keeps them). */
  function logChange(dealId: string | null, what: string, before: unknown, after: unknown) {
    const shown = (v: unknown) => (v == null || v === "" ? null : String(v));
    if (shown(before) === shown(after)) return;
    const x = dealId ? allLeads().find((l) => l.dealId === dealId) : null;
    st.changes.unshift({ id: ++st.n, at: new Date().toISOString(), by: who.kind === "sm" ? who.sm : "You", dealId, client: x?.Client_Name ?? null, sm: x?.sm ?? null, what, before: shown(before), after: shown(after) });
  }

  /** A stage move as the CRM saves it: the sheet's Zoho disposition, the sales pages' stage, the answers on the lead. */
  function moveTo(dealId: string, page: string, fields?: Record<string, any>) {
    const zoho = sheet0.zohoChoices.includes(page) ? page : "Design Discussion"; // the Master Sheet counts the qualification form under Design Discussion
    const was = allLeads().find((l) => l.dealId === dealId);
    logChange(dealId, "Zoho disposition", was?.Stage, page);
    const p = (st.leads[dealId] ||= {});
    Object.assign(p, { Stage: page, Zoho_Disposition: zoho, Zoho_Stage: page });
    // The Zoho disposition changed: the Pipeline disposition follows it, Closed included, as the CRM does (follow_stage).
    const disp = Object.entries<string[]>(sheet0.config.dispositionStages || {}).find(([, stages]) => stages.includes(page))?.[0];
    if (disp) {
      logChange(dealId, "Pipeline disposition", was?.Pipeline_Disposition, disp);
      p.Pipeline_Disposition = disp;
    }
    if (fields?.Follow_Up_Date_Time) p.Follow_Up = fields.Follow_Up_Date_Time;
    if (fields?.Lead_Source) p.Source = fields.Lead_Source;
  }

  /** A CRM order for a deal closed here: its value, the plan's shares, nothing paid yet (paise, as the CRM keeps money). */
  function openOrder(dealId: string, f: Record<string, any>) {
    const x = lead(dealId)!;
    const value = Math.round(Number(f.Order_Amount || x.Value || 0) * 100);
    const shares = String(f.Selected_Milestone || "50 · 25 · 25").match(/\d+/g)!.map(Number);
    const names = ["Booking", "Production", "PDI", "Dispatch"];
    const mgmt = Math.round(Number(f.Management_Discount || 0) * 100), bankBase = value - mgmt, gst = Math.round(bankBase * 0.18);
    st.money[dealId] = {
      orderId: "crm-deal-" + dealId, reference: "SR-" + String(Object.keys(st.money).length + 1).padStart(4, "0"), client: x.Client_Name, stage: "booking",
      value, plan: "SM", plans: { SM: shares.map((s, i) => [names[i] || "Share " + (i + 1), s]) }, obv: null, bankPct: null, faPct: null, archPct: null, split: null,
      parts: { obv: null, bankPct: null, faPct: 0, archPct: 0, bankBase, gst, bank: bankBase + gst, managementDiscount: mgmt, freeAccessories: 0, management: mgmt, total: bankBase + gst + mgmt, successFees: 0, net: bankBase },
      ledger: shares.map((s, i) => ({ name: names[i] || "Share " + (i + 1), percent: s, amount: Math.round(((bankBase + gst) * s) / 100), paid: 0, due: Math.round(((bankBase + gst) * s) / 100) })),
      splitLocked: null, received: { bank: 0, md: 0 }, due: { bank: bankBase + gst, md: mgmt }, receipts: [], canEdit: who.kind === "head", canAdd: true,
    };
  }
  const money = (dealId: string) => st.money[dealId] || snap.money[dealId];

  function toBin(kind: string, ref: string, title: string, data: any) {
    const bid = id("bin");
    st.bin.unshift({ id: bid, kind, ref, title, data, deletedBy: who.kind === "head" ? "Sameer" : who.sm, deletedAt: now(), restoredBy: null, restoredAt: null });
    return bid;
  }

  const fail = (status: number, detail: string) => ({ status, data: { detail } });
  type Out = { status: number; data: any };

  function route(method: string, url: URL, body: any): Out {
    const p = url.pathname, q = url.searchParams;
    let m: RegExpExecArray | null;
    const ok = (data: any): Out => ({ status: 200, data });
    if (method === "get" && p === "/api/sales/me") return ok({ sm: who.kind === "sm" ? who.sm : null, canEdit: who.kind === "head", head: who.kind === "head" });
    if (method === "get" && p === "/api/sales/sheet") return ok(sheet());
    if (method === "get" && p === "/api/sales/sheet/layout") return ok(snap.layout);
    if (method === "get" && p === "/api/sales/places") return ok(snap.places);
    // Zoho's Deal fields as columns: the list, and the chosen fields' values for the leads this copy holds.
    if (method === "get" && p === "/api/sales/columns/catalog") return ok({ fields: snap.columns || [] });
    if (method === "get" && p === "/api/sales/columns") {
      const want = (q.get("fields") || "").split(",").filter(Boolean);
      const values: Record<string, Record<string, unknown>> = {};
      for (const x of allLeads()) {
        const v = (snap.columnValues || {})[x.dealId];
        if (v && mine(x.sm)) values[x.dealId] = Object.fromEntries(want.filter((k) => k in v).map((k) => [k, v[k]]));
      }
      return ok({ values });
    }
    if (method === "get" && p === "/api/sales/architects") return ok(snap.architects);
    if (method === "get" && p === "/api/sales/stage-form") {
      const spec = snap.stageForms[q.get("to") || ""];
      return spec ? ok({ ...spec, values: {} }) : fail(422, "Choose one of the stages.");
    }
    if (method === "post" && p === "/api/sales/sheet/lead") {
      const x = lead(body.dealId);
      if (!x) return fail(404, "Unknown lead.");
      if (who.kind === "sm" && body.column !== "Zoho_Disposition") return fail(403, "This belongs to the Sales Head.");
      if (body.column === "Zoho_Disposition") {
        if (body.stay) Object.assign((st.leads[x.dealId] ||= {}), body.fields?.Follow_Up_Date_Time ? { Follow_Up: body.fields.Follow_Up_Date_Time } : {}); // revisited: answers only
        else moveTo(x.dealId, body.value, body.fields);
      }
      else {
        const v = body.column === "Value" ? Number(String(body.value ?? "").replace(/[₹,\s]/g, "")) || null : body.value;
        logChange(x.dealId, ({ Pipeline_Disposition: "Pipeline disposition", Value: "Value", Closure_Week: "Week of closure" } as Record<string, string>)[body.column] ?? body.column, x[body.column], v);
        (st.leads[x.dealId] ||= {})[body.column] = v;
      }
      save();
      return ok({ ok: true, queued: false });
    }
    if (method === "get" && p === "/api/sales/changes") return ok({ changes: st.changes });
    if (method === "get" && p.startsWith("/api/sales/ids/")) return ok({ customer: null, projects: [], orders: [] }); // customer / project codes live in the CRM only
    if (method === "post" && p === "/api/sales/sheet/disposition") {
      const x = lead(body.dealId);
      if (!x) return fail(404, "Unknown lead.");
      const d = body.disposition || null, p2 = (st.leads[x.dealId] ||= {});
      if (d && !sheet0.config.dispositions.includes(d)) return fail(422, "Choose one of: " + sheet0.config.dispositions.join(", "));
      if (d && !(sheet0.config.weeks || []).includes(body.week)) return fail(422, "Week of closure: choose one of the weeks.");
      if (d && !(Number(body.value) > 0)) return fail(422, "Value: the order value is needed.");
      logChange(x.dealId, "Pipeline disposition", x.Pipeline_Disposition, d);
      if (d) {
        logChange(x.dealId, "Value", x.Value, Number(body.value));
        logChange(x.dealId, "Week of closure", x.Closure_Week, body.week);
      }
      Object.assign(p2, d ? { Pipeline_Disposition: d, Value: Number(body.value), Closure_Week: body.week } : { Pipeline_Disposition: null });
      save();
      return ok({ ok: true });
    }
    if (method === "post" && p === "/api/sales/sheet/target") {
      if (who.kind !== "head") return fail(403, "This belongs to the Sales Head.");
      const sm = Object.entries<string>(sheet0.smIds).find(([, v]) => v === body.smId)?.[0];
      if (sm) {
        logChange(null, `Target · ${sm} · ${body.month}`, (st.targets[sm] || {})[body.month] ?? sheet0.targets[sm]?.[body.month], body.amount);
        (st.targets[sm] ||= {})[body.month] = body.amount;
      }
      save();
      return ok({ ok: true });
    }
    if (method === "post" && p === "/api/sales/sheet/cell") {
      if (who.kind !== "head") return fail(403, "This belongs to the Sales Head.");
      st.edits[body.tab + "!" + body.ref] = body.value;
      save();
      return ok({ ok: true });
    }
    if (method === "post" && p === "/api/sales/leads") {
      if (who.kind !== "head") return fail(403, "This belongs to the Sales Head.");
      const dealId = id("crm");
      (st.added[body.sm] ||= []).push({ dealId, Client_Name: body.name, Mobile: body.mobile, Area: body.city, Value: body.value, Date_Given: new Date().toLocaleDateString("en-CA"), Zoho_Disposition: "New", Stage: "New", Lead_Source: sheet0.config.sources[1], Pipeline_Disposition: null, Closure_Week: null });
      save();
      return ok({ dealId });
    }
    if ((m = /^\/api\/sales\/leads\/([^/]+)\/delete$/.exec(p)) && method === "post") {
      const x = lead(decodeURIComponent(m[1]));
      if (!x || who.kind !== "head") return fail(x ? 403 : 404, x ? "This belongs to the Sales Head." : "Unknown lead.");
      st.hidden.push(x.dealId);
      const binId = toBin("lead", x.dealId, x.Client_Name || "Lead", {});
      save();
      return ok({ ok: true, binId });
    }
    // ---- the lead's own forms
    if ((m = /^\/api\/sales\/quote\/(.+)$/.exec(p)) && method === "get") {
      const x = lead(decodeURIComponent(m[1]));
      return x ? ok({ ...snap.quote, dealId: x.dealId, client: x.Client_Name, saved: st.forms[x.dealId]?.quote ?? null, answers: st.forms[x.dealId]?.quote?.answers ?? {} }) : fail(404, "Unknown lead.");
    }
    if (method === "post" && p === "/api/sales/quote") {
      if (!lead(body.dealId)) return fail(404, "Unknown lead.");
      (st.forms[body.dealId] ||= {}).quote = body;
      if (!body.stay) moveTo(body.dealId, "Lead Qualification Form");
      save();
      return ok({ ok: true });
    }
    if ((m = /^\/api\/sales\/plan\/(.+)$/.exec(p)) && method === "get") {
      const x = lead(decodeURIComponent(m[1]));
      return x ? ok({ ...snap.plan, dealId: x.dealId, client: x.Client_Name, saved: st.forms[x.dealId]?.plan ?? null, value: st.forms[x.dealId]?.plan?.value ?? x.Value }) : fail(404, "Unknown lead.");
    }
    if (method === "post" && p === "/api/sales/plan") {
      if (!lead(body.dealId)) return fail(404, "Unknown lead.");
      (st.forms[body.dealId] ||= {}).plan = body;
      if (!body.stay) moveTo(body.dealId, "Payment Awaited", { Follow_Up_Date_Time: body.followUp });
      save();
      return ok({ ok: true });
    }
    if ((m = /^\/api\/sales\/closure\/([^/]+)\/files$/.exec(p)) && method === "get") return ok({ dealId: decodeURIComponent(m[1]), files: [] });
    if ((m = /^\/api\/sales\/closure\/([^/]+)$/.exec(p)) && method === "get") {
      const x = lead(decodeURIComponent(m[1]));
      if (!x) return fail(404, "Unknown lead.");
      const f = st.forms[x.dealId] || {};
      const plan = f.plan ? { Selected_Milestone: f.plan.plan, Order_Amount: f.plan.value, Management_Discount: f.plan.managementDiscount, Accessories: f.plan.accessoriesPct } : {};
      const values = f.closure ?? { Name: x.Client_Name, Mobile: x.Mobile, Order_Amount: x.Value, Region: x.Region, Billing_Name: x.Client_Name, Billing_Address_City: x.Area, Shipping_Address_City: x.Area, Billing_Address_Country_Region: "India", Shipping_Address_Country_Region: "India", ...plan };
      return ok({ ...snap.closure, dealId: x.dealId, title: x.Client_Name, owner: x.sm, values: Object.fromEntries(Object.entries(values).filter(([, v]) => v != null && v !== "")), closedAt: f.closedAt ?? null, zohoOrderId: null });
    }
    if (method === "post" && p === "/api/sales/closure") {
      if (!lead(body.dealId)) return fail(404, "Unknown lead.");
      const f = (st.forms[body.dealId] ||= {});
      f.closure = body.fields;
      f.closedAt ||= now();
      moveTo(body.dealId, "Closed");
      if (!money(body.dealId)) openOrder(body.dealId, body.fields);
      save();
      return ok({ ok: true, pushMode: "dry_run", zohoOrderId: null });
    }
    if ((m = /^\/api\/sales\/journey\/(.+)$/.exec(p)) && method === "get") {
      const x = lead(decodeURIComponent(m[1]));
      if (!x) return fail(404, "Unknown lead.");
      const stage = x.Stage || x.Zoho_Disposition || "New";
      return ok({
        deal: { id: x.dealId, title: x.Client_Name, owner: x.sm, stage, group: stage, value: x.Value ?? null, created: x.Date_Given ?? null, closing: null, city: x.Area ?? null },
        history: [{ stage, group: stage, at: x.Date_Given || now(), by: x.sm, days: null, now: true }],
        blueprint: { name: "Deal Stage Wise", current: stage, transitions: [] }, activity: [], payments: { items: [], owed: 0, received: 0 }, order: null,
      });
    }
    // ---- money and payments
    if ((m = /^\/api\/sales\/orders\/([^/]+)\/money$/.exec(p))) {
      const d = decodeURIComponent(m[1]), mo = money(d);
      if (!lead(d) || !mo) return fail(404, "No order in the CRM yet.");
      if (method === "get") return ok({ ...mo, canEdit: who.kind === "head", canAdd: true });
      if (who.kind !== "head") return fail(403, "This belongs to the Sales Head.");
      st.money[d] = { ...mo, plan: body.plan || mo.plan, obv: body.obv ?? mo.obv, bankPct: body.bankPct ?? mo.bankPct, faPct: body.faPct ?? mo.faPct, archPct: body.archPct ?? mo.archPct };
      save();
      return ok(st.money[d]);
    }
    if ((m = /^\/api\/sales\/orders\/([^/]+)\/payments$/.exec(p)) && method === "post") {
      const d = decodeURIComponent(m[1]), mo = money(d);
      if (!lead(d) || !mo) return fail(404, "No order in the CRM yet.");
      const r = { id: id("pay"), amount: body.amount, date: body.date, mode: body.mode, kind: body.kind, share: body.share, reference: body.reference, note: body.note || "", source: "sales", files: [], status: "Requested", at: now(), reason: "" };
      st.money[d] = { ...mo, receipts: [...mo.receipts, r] };
      save();
      return ok(st.money[d]);
    }
    if ((m = /^\/api\/sales\/orders\/([^/]+)\/payments\/([^/]+)\/approve$/.exec(p)) && method === "post") {
      const d = decodeURIComponent(m[1]), mo = money(d);
      if (who.kind !== "head") return fail(403, "The Sales Head approves payments.");
      st.money[d] = { ...mo, receipts: mo.receipts.map((r: any) => (r.id === m![2] ? { ...r, status: body.approve ? "Approved" : "Rejected", reason: body.reason || "" } : r)) };
      save();
      return ok(st.money[d]);
    }
    if ((m = /^\/api\/sales\/orders\/([^/]+)\/pi$/.exec(p)) && method === "get") {
      const pi = snap.pi[decodeURIComponent(m[1]) + "|" + q.get("share")];
      return pi ? ok(pi) : fail(404, "The PI is made in the live CRM for this order.");
    }
    // ---- files on a lead (kept in this browser; opening one is for the live CRM)
    if ((m = /^\/api\/sales\/files\/([^/]+)$/.exec(p))) {
      const d = decodeURIComponent(m[1]);
      if (!lead(d)) return fail(404, "Unknown lead.");
      if (method === "get") return ok({ files: st.files[d] || [], kinds: ["receipt", "site", "closure", "layout"], limit: 10, maxBytes: 15 * 1048576, maxBytesFor: { layout: 25 * 1048576 }, anyType: ["layout"] });
      const f = { id: id("file"), kind: q.get("kind"), name: q.get("name") || "file", size: body?.size ?? 0, type: body?.type || "application/octet-stream", at: now(), mine: true };
      (st.files[d] ||= []).push(f);
      save();
      return ok(f);
    }
    if ((m = /^\/api\/sales\/files\/([^/]+)\/([^/]+)$/.exec(p)) && method === "delete") {
      const d = decodeURIComponent(m[1]), f = (st.files[d] || []).find((x) => x.id === m![2]);
      if (!f) return fail(404, "Unknown file.");
      st.files[d] = st.files[d].filter((x) => x.id !== f.id);
      const binId = toBin("file", f.id, f.name, { dealId: d, row: f });
      save();
      return ok({ ok: true, binId });
    }
    // ---- calendar
    if (method === "get" && p === "/api/sales/calendar") {
      const sm = who.kind === "sm" ? who.sm : q.get("sm") || "";
      const a = q.get("start") || "", b = q.get("end") || "", inside = (s: string) => !!s && s.slice(0, 10) >= a && s.slice(0, 10) <= b;
      const c = snap.calendar[sm] || { events: [], followUps: [], calls: [] };
      const events = [...c.events, ...(st.events[sm] || [])].filter((e: any) => !st.gone.includes(e.id) && inside(e.at));
      return ok({ sm, events, followUps: c.followUps.filter((x: any) => inside(x.at) && !st.hidden.includes(x.dealId)), calls: c.calls.filter((x: any) => inside(x.day) && !st.hidden.includes(x.dealId)) });
    }
    if (method === "post" && p === "/api/sales/calendar/events") {
      const sm = who.kind === "sm" ? who.sm : body.sm;
      const e = { id: id("event"), title: body.title, at: new Date(body.at).toISOString(), minutes: body.minutes || 30, dealId: body.dealId, note: body.note, mine: true };
      (st.events[sm] ||= []).push(e);
      save();
      return ok({ id: e.id });
    }
    if ((m = /^\/api\/sales\/calendar\/events\/(.+)$/.exec(p)) && method === "delete") {
      const eid = decodeURIComponent(m[1]);
      const all = Object.values(st.events).flat().concat(Object.values<any>(snap.calendar).flatMap((c: any) => c.events));
      const e = all.find((x: any) => x.id === eid);
      st.gone.push(eid);
      const binId = toBin("event", eid, e?.title || "Calendar entry", {});
      save();
      return ok({ ok: true, binId });
    }
    // ---- incentives (as worked out in the CRM when the artifact was made)
    if (method === "get" && p === "/api/sales/incentive") {
      const month = q.get("month") || "", sm = who.kind === "sm" ? who.sm : q.get("sm") || "", count = q.get("count") || "";
      const hit = snap.incentive[`${month}|${sm}|${sm ? "" : count}`] || snap.incentive[`${month}|${sm}|`];
      return hit ? ok(hit) : fail(404, "No incentive figures for that month in this copy.");
    }
    // ---- bin and history
    // The bin: the Sales Head restores; a sales manager sees what was deleted on their leads or by them, view only.
    if (method === "get" && p === "/api/sales/bin") return ok({ items: who.kind === "head" ? st.bin : st.bin.filter((x) => x.deletedBy === who.sm || (x.kind === "lead" && lead(x.ref))), canRestore: who.kind === "head" });
    if ((m = /^\/api\/sales\/bin\/([^/]+)\/restore$/.exec(p)) && method === "post") {
      if (who.kind !== "head") return fail(403, "The Sales Head restores from the bin.");
      const it = st.bin.find((x) => x.id === m![1]);
      if (!it || it.restoredAt) return fail(it ? 409 : 404, it ? "Already restored." : "Not in the bin.");
      if (it.kind === "lead") st.hidden = st.hidden.filter((x) => x !== it.ref);
      if (it.kind === "event") st.gone = st.gone.filter((x) => x !== it.ref);
      if (it.kind === "file") (st.files[it.data.dealId] ||= []).push(it.data.row);
      Object.assign(it, { restoredAt: now(), restoredBy: who.kind === "head" ? "Sameer" : who.sm });
      save();
      return ok({ ok: true, kind: it.kind, ref: it.ref });
    }
    if (method === "get" && p === "/api/sales/history") return ok({ days: [{ day: snap.built, savedAt: snap.built + "T18:00:00+05:30" }], keep: 120 });
    if ((m = /^\/api\/sales\/history\/([^/]+)$/.exec(p)) && method === "get") {
      const s0 = sheet();
      return ok({ ...s0, rows: who.kind === "head" ? sheet0.rows : s0.rows, canEdit: false, readOnly: true, day: m[1], savedAt: snap.built + "T18:00:00+05:30", canRecover: false });
    }
    if (/^\/api\/sales\/history\/[^/]+\/recover$/.test(p)) return fail(403, "Only an admin recovers a day, in the live CRM.");
    // ---- the rest of the CRM is not in this artifact
    if (p.startsWith("/api/notifications")) return ok({ items: [], unread: 0, writable: false });
    return fail(404, "That part of the CRM is not in this artifact.");
  }

  return async (config: InternalAxiosRequestConfig): Promise<AxiosResponse> => {
    const url = new URL(config.url || "", "https://crm.invalid");
    for (const [k, v] of Object.entries(config.params || {})) url.searchParams.set(k, String(v));
    let body: any = config.data;
    if (typeof body === "string") {
      try {
        body = JSON.parse(body);
      } catch {
        /* a file's bytes */
      }
    }
    await new Promise((r) => setTimeout(r, 120)); // a moment, so loading states show as they do live
    const out = route((config.method || "get").toLowerCase(), url, body);
    const response = { data: out.data, status: out.status, statusText: String(out.status), headers: {}, config, request: {} } as AxiosResponse;
    if (out.status >= 400) {
      const { AxiosError } = await import("axios");
      throw new AxiosError(out.data.detail, String(out.status), config, {}, response);
    }
    return response;
  };
}
