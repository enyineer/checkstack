import { describe, expect, it } from "bun:test";
import {
  buildActionMenu,
  pickPrimaryAction,
  type ReportedAction,
} from "./systemActions.logic";

const action = (
  overrides: Partial<ReportedAction> & Pick<ReportedAction, "id">,
): ReportedAction => ({
  placement: "menu",
  priority: 0,
  state: { visible: true, label: overrides.id },
  ...overrides,
});

describe("pickPrimaryAction", () => {
  it("picks the highest-priority visible, enabled primary candidate", () => {
    const picked = pickPrimaryAction([
      action({ id: "declare", placement: "primary", priority: 10 }),
      action({ id: "open-inc", placement: "primary", priority: 20 }),
      action({
        id: "hidden",
        placement: "primary",
        priority: 99,
        state: { visible: false, label: "x" },
      }),
      action({
        id: "disabled",
        placement: "primary",
        priority: 50,
        state: { visible: true, label: "x", disabledReason: "no" },
      }),
      action({ id: "menu-item", priority: 100 }),
    ]);
    expect(picked?.id).toBe("open-inc");
  });

  it("returns nothing without candidates or while unreported", () => {
    expect(pickPrimaryAction([])).toBeUndefined();
    expect(
      pickPrimaryAction([action({ id: "a", placement: "primary", state: undefined })]),
    ).toBeUndefined();
  });
});

describe("buildActionMenu", () => {
  it("groups visible menu actions respond, monitor, manage, danger by priority", () => {
    const menu = buildActionMenu([
      action({ id: "delete", group: "danger", priority: 1 }),
      action({ id: "edit", priority: 2 }),
      action({ id: "subscribe", group: "manage", priority: 1 }),
      action({ id: "declare", group: "respond", priority: 5 }),
      action({ id: "schedule", group: "respond", priority: 2 }),
      action({ id: "add-check", group: "monitor" }),
      action({ id: "invisible", state: { visible: false, label: "x" } }),
      action({ id: "primary-only", placement: "primary" }),
    ]);
    expect(menu.map((group) => group.map((item) => item.id))).toEqual([
      ["schedule", "declare"],
      ["add-check"],
      ["subscribe", "edit"],
      ["delete"],
    ]);
  });
});
