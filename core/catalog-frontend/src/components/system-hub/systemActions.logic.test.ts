import { describe, expect, it } from "bun:test";
import { extensionScope } from "@checkstack/frontend-api";
import { SystemActionsSlot } from "@checkstack/catalog-common";
import {
  buildActionMenu,
  findEmptyStateAction,
  pickPrimaryAction,
  type ReportedAction,
} from "./systemActions.logic";

const action = (
  overrides: Partial<ReportedAction> & Pick<ReportedAction, "id">,
): ReportedAction => ({
  placement: "menu",
  order: 0,
  precedence: 0,
  state: { visible: true, label: overrides.id },
  ...overrides,
});

describe("pickPrimaryAction", () => {
  it("picks the highest-precedence visible, enabled primary candidate", () => {
    const picked = pickPrimaryAction([
      action({ id: "declare", placement: "primary", precedence: 10 }),
      action({ id: "open-inc", placement: "primary", precedence: 20 }),
      action({
        id: "hidden",
        placement: "primary",
        precedence: 99,
        state: { visible: false, label: "x" },
      }),
      action({
        id: "disabled",
        placement: "primary",
        precedence: 50,
        state: { visible: true, label: "x", disabledReason: "no" },
      }),
      action({ id: "menu-item", precedence: 100 }),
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
  it("groups visible menu actions respond, monitor, manage, danger by order", () => {
    const menu = buildActionMenu([
      action({ id: "delete", group: "danger", order: 1 }),
      action({ id: "edit", order: 2 }),
      action({ id: "subscribe", group: "manage", order: 1 }),
      action({ id: "declare", group: "respond", order: 5 }),
      action({ id: "schedule", group: "respond", order: 2 }),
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

describe("findEmptyStateAction", () => {
  const ext = extensionScope({ plugin: { pluginId: "healthcheck" } });
  const addCheck = ext.metadata(SystemActionsSlot, {
    id: "system-action.add-check",
    metadata: {
      placement: "menu",
      order: 10,
      useAction: () => ({ visible: true, label: "New health check" }),
    },
  });
  const emptyState = { title: "No checks", things: "checks", description: "x", action: addCheck };

  it("matches the referenced extension by its persisted full id", () => {
    expect(addCheck.id).toBe("healthcheck.system-action.add-check");
    const reported = [
      action({ id: "incident.system-action.declare" }),
      action({ id: "healthcheck.system-action.add-check" }),
    ];
    expect(findEmptyStateAction({ emptyState, actions: reported })?.id).toBe(
      "healthcheck.system-action.add-check",
    );
  });

  it("returns nothing when the action did not report or none is named", () => {
    expect(
      findEmptyStateAction({ emptyState, actions: [action({ id: "other" })] }),
    ).toBeUndefined();
    expect(
      findEmptyStateAction({
        emptyState: { title: "t", things: "checks", description: "d" },
        actions: [action({ id: "other" })],
      }),
    ).toBeUndefined();
  });
});
