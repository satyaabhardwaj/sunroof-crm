import { describe, expect, it } from "vitest";
import { addressLine, groupVisits, nextAction, type VisitRow } from "@/components/measurement/visits";
import type { Order, Visit } from "@/types/sunroof";

const now = new Date("2026-11-16T10:00:00+05:30");
const visit = (status: string, start: string) => ({ id: start + status, kind: "measurement", workerId: "w", start, end: start, status, checklist: [], documents: [] }) as Visit;
const row = (v: Visit) => ({ order: { id: "o" } as Order, visit: v }) as VisitRow;

describe("measurement visit lists", () => {
  it("today holds open visits for today and any overdue ones; done holds the rest", () => {
    const g = groupVisits([
      row(visit("confirmed", "2026-11-15T09:00:00+05:30")),
      row(visit("departed", "2026-11-16T09:00:00+05:30")),
      row(visit("pending", "2026-11-18T13:00:00+05:30")),
      row(visit("submitted", "2026-11-14T09:00:00+05:30")),
      row(visit("approved", "2026-11-13T09:00:00+05:30")),
    ], now);
    expect([g.today.length, g.upcoming.length, g.done.length]).toEqual([2, 1, 2]);
    expect(g.done[0].visit.status).toBe("approved"); // newest done first after reverse of start order
  });
  it("one next step per status; only installation managers confirm", () => {
    expect(nextAction(visit("pending", ""), true)).toBe("confirm");
    expect(nextAction(visit("pending", ""), false)).toBeNull();
    expect(nextAction(visit("confirmed", ""), false)).toBe("depart");
    expect(nextAction(visit("departed", ""), false)).toBe("arrive");
    expect(nextAction(visit("corrections", ""), false)).toBe("results");
    expect(nextAction(visit("submitted", ""), false)).toBeNull();
  });
  it("addresses do not repeat the city", () => {
    expect(addressLine({ shippingAddress: "12 Sample Road, Pune", city: "Pune", state: "Maharashtra", location: "Pune" } as Order)).toBe("12 Sample Road, Pune, Maharashtra");
    expect(addressLine({ location: "Delhi" } as Order)).toBe("Delhi");
  });
});
