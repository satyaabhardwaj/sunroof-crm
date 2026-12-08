/**
 * The closure form's money, from start to finish (owner, 8 Dec 2026: "how much cash, how much discount, how much PDC
 * (the management discount), how much inflow, how much outflow, the architect's commission"). backend/sales_sheet.py
 * money_flow is the same sums for the server (it fills the automatic fields on save); keep the two in step.
 *
 *  order value = the agreed price before tax (freight included)
 *  bank part   = order value − management discount, plus GST on it (Indian clients; the Tax chosen)
 *  cash / PDC  = the management discount, plus the free accessories % on it
 *  inflow      = bank + cash; outflow = GST to the government + the architect's commission (% of the order value)
 *  net inflow  = inflow − outflow
 */
export type MoneyFlow = {
  offer: number; discount: number; value: number; freight: number;
  management: number; accessories: number; cash: number;
  bankBase: number; gstPct: number; gst: number; bank: number;
  inflow: number; commissionPct: number; commission: number; outflow: number; net: number;
  booking: number; toCollect: number; retentionPct: number; retention: number;
  /** The bank part by milestone, from the payment plan's shares (the management part is paid with the first). */
  milestones: { share: number; bank: number }[];
  production: number; beforeDispatch: number;
};

const round = (n: number) => Math.round(n * 100) / 100;
const amount = (v: unknown) => Number(String(v ?? "").replace(/[^\d.]/g, "")) || 0;

export function moneyFlow(values: Record<string, unknown>, taxRates: Record<string, number>): MoneyFlow {
  const value = amount(values.Order_Amount);
  const offer = amount(values.Details_Offer_Price) || value;
  const management = Math.min(amount(values.Management_Discount), value);
  const accessories = round((management * amount(values.Accessories)) / 100);
  const gstPct = taxRates[String(values.Tax_Type ?? "")] ?? 0;
  const bankBase = round(value - management);
  const gst = round((bankBase * gstPct) / 100);
  const bank = round(bankBase + gst);
  const cash = round(management + accessories);
  const inflow = round(bank + cash);
  const commissionPct = values.Architect_Involved === "No" ? 0 : amount(values.Architect_Commission);
  const commission = round((value * commissionPct) / 100);
  const outflow = round(gst + commission);
  const shares = (String(values.Selected_Milestone ?? "").match(/\d+/g) ?? []).map(Number);
  const milestones = shares.map((share) => ({ share, bank: round((bank * share) / 100) }));
  const booking = amount(values.Details_Advance_Paid);
  const retentionPct = amount(values.Retention_Percent);
  return {
    offer, discount: round(Math.max(0, offer - value)), value, freight: amount(values.Freight),
    management, accessories, cash, bankBase, gstPct, gst, bank, inflow, commissionPct, commission, outflow, net: round(inflow - outflow),
    booking, toCollect: round(Math.max(0, inflow - booking)), retentionPct, retention: round((bank * retentionPct) / 100),
    milestones,
    production: milestones[1]?.bank ?? 0,
    beforeDispatch: round(milestones.slice(2).reduce((s, m) => s + m.bank, 0)),
  };
}

/** The price breakdown's fields the form fills by itself (sent to Zoho with the order). */
export function autoFields(f: MoneyFlow): Record<string, number> {
  return { Details_Final_Price: f.value, Details_Discount: f.discount, Details_GST: f.gst, Details_Prod_Payment: f.production, Details_Reqd_Dispatch: f.beforeDispatch };
}
