import { describe, expect, it } from "vitest";
import { dueLabel, formatDay, formatRelative, todayIST } from "../dates";

const now = new Date("2026-11-16T10:00:00+05:30");

describe("dates in India time", () => {
  it("today is the Indian date even late at night UTC", () => {
    expect(todayIST(new Date("2026-11-15T20:00:00Z"))).toBe("2026-11-16");
  });
  it("formats days, adding the year only when needed", () => {
    expect(formatDay("2026-11-20", now)).toBe("20 Nov");
    expect(formatDay("2027-01-05", now)).toBe("5 Jan 2027");
    expect(formatDay(null, now)).toBe("—");
  });
  it("relative times", () => {
    expect(formatRelative("2026-11-16T09:58:00+05:30", now)).toBe("2 min ago");
    expect(formatRelative("2026-11-16T07:00:00+05:30", now)).toBe("3 h ago");
    expect(formatRelative("2026-11-15T09:00:00+05:30", now)).toBe("yesterday");
    expect(formatRelative("2026-11-01T09:00:00+05:30", now)).toBe("1 Nov");
  });
  it("due labels", () => {
    expect(dueLabel("2026-11-14", now)).toEqual({ text: "Overdue · 14 Nov", tone: "danger" });
    expect(dueLabel("2026-11-16", now)).toEqual({ text: "Due today", tone: "warning" });
    expect(dueLabel("2026-11-20", now)?.tone).toBe("neutral");
    expect(dueLabel(null, now)).toBeNull();
  });
});
