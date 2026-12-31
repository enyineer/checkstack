import { describe, expect, it } from "bun:test";
import { addsAdministrator, nextRoleIds } from "./roles-cell.logic";

describe("nextRoleIds", () => {
  it("sends the whole list and keeps roles the dialog does not offer", () => {
    expect(
      nextRoleIds({
        current: ["hidden", "viewer"],
        offered: ["viewer", "editor"],
        ticked: new Set(["editor"]),
      }),
    ).toEqual(["hidden", "editor"]);
  });
});

describe("addsAdministrator", () => {
  it("is true only when somebody becomes one", () => {
    expect(addsAdministrator({ current: ["viewer"], next: ["viewer", "admin"] })).toBe(true);
    expect(addsAdministrator({ current: ["admin"], next: ["admin", "viewer"] })).toBe(false);
    expect(addsAdministrator({ current: ["admin"], next: ["viewer"] })).toBe(false);
  });
});
