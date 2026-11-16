import { beforeEach, describe, expect, it } from "vitest";
import { useUi } from "@/hooks/use-ui-store";

describe("pinned views", () => {
  beforeEach(() => useUi.setState({ pinned: {}, views: {}, user: "", hydrated: false }));
  it("trying a view does not pin it; Pin does; pressing again unpins", () => {
    const s = useUi.getState();
    s.setUser("design@example.com");
    s.setView("design", "table");
    expect(useUi.getState().pinned.design).toBeUndefined();
    useUi.getState().togglePin("design", "kanban");
    expect(useUi.getState().pinned.design).toBe("kanban");
    expect(useUi.getState().views.design).toBe("kanban");
    useUi.getState().togglePin("design", "kanban");
    expect(useUi.getState().pinned.design).toBeUndefined();
  });
  it("each screen keeps its own pin", () => {
    useUi.getState().togglePin("design", "table");
    useUi.getState().togglePin("factory", "table");
    useUi.getState().togglePin("factory", "kanban");
    expect(useUi.getState().pinned).toEqual({ design: "table", factory: "kanban" });
  });
});
