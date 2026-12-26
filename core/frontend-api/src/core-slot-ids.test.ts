import { describe, expect, it } from "bun:test";
import * as slots from "./slots";

/** Every slot the host itself owns, by id. */
const coreSlotIds = Object.values(slots)
  .filter(
    (value): value is typeof slots.AppStatusSlot =>
      typeof value === "object" && value !== null && "id" in value && typeof value.id === "string",
  )
  .map((slot) => slot.id)
  .filter((id) => id.startsWith("core."));

describe("core slot ids", () => {
  it("name the area and the place, `core.<area>.<name>`", () => {
    expect(coreSlotIds.length).toBeGreaterThan(5);
    expect(coreSlotIds.filter((id) => id.split(".").length < 3)).toEqual([]);
  });

  it("call the frame around the pages `shell`, never `layout`", () => {
    expect(coreSlotIds.filter((id) => id.startsWith("core.layout"))).toEqual([]);
    expect(coreSlotIds).toContain("core.shell.app-status");
    expect(coreSlotIds).toContain("core.shell.user-menu.items");
    expect(coreSlotIds).toContain("core.dashboard.widget");
  });
});
