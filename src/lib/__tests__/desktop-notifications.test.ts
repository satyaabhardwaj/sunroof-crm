import { describe, expect, it } from "vitest";
import { freshNotices } from "@/hooks/use-desktop-notifications";
import type { Notice } from "@/types/sunroof";

const n = (id: string, unread = true) => ({ id, orderId: "o", reference: "R", text: id, at: "", column: "work", unread }) as Notice;

describe("laptop notifications pick only what is new", () => {
  it("the first look only remembers what is already in the bell", () => {
    const first = freshNotices([n("a"), n("b")], null);
    expect(first.fresh).toEqual([]);
    const next = freshNotices([n("c"), n("a"), n("b"), n("d", false)], first.known);
    expect(next.fresh.map((x) => x.id)).toEqual(["c"]);
    expect(freshNotices([n("c"), n("a")], next.known).fresh).toEqual([]);
  });
});
