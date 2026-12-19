import { describe, expect, it } from "bun:test";
import { icons } from "lucide-react";
import { legacyLucideIconNames, resolveIconName } from "./legacy-icon-names";

describe("legacy lucide icon names", () => {
  it("maps every old name to an icon the pinned lucide has", () => {
    for (const [oldName, current] of Object.entries(legacyLucideIconNames)) {
      expect({ oldName, exists: current in icons }).toEqual({ oldName, exists: true });
    }
  });

  it("only lists names the pinned lucide no longer has", () => {
    for (const oldName of Object.keys(legacyLucideIconNames)) {
      expect({ oldName, stillCurrent: oldName in icons }).toEqual({
        oldName,
        stillCurrent: false,
      });
    }
  });

  it("resolves an old stored name and leaves current names alone", () => {
    expect(resolveIconName("CircleAlert")).toBe("CircleExclamationPoint");
    expect(resolveIconName("Trash2")).toBe("Trash");
    expect(resolveIconName("Activity")).toBe("Activity");
  });
});
