import { describe, expect, it } from "bun:test";
import {
  initialNewUserRoleIds,
  newUserNeedsRoleUpdate,
} from "./new-user-roles.logic";

describe("new user roles", () => {
  it("preselects Viewer, the role every new user gets", () => {
    expect(initialNewUserRoleIds({ assignableRoleIds: ["viewer", "editor"] })).toEqual(["viewer"]);
    expect(initialNewUserRoleIds({ assignableRoleIds: ["editor"] })).toEqual([]);
  });

  it("needs no follow-up call when only Viewer is selected", () => {
    expect(newUserNeedsRoleUpdate({ selectedRoleIds: ["viewer"] })).toBe(false);
  });

  it("replaces the default for any other selection, including none", () => {
    expect(newUserNeedsRoleUpdate({ selectedRoleIds: ["editor"] })).toBe(true);
    expect(newUserNeedsRoleUpdate({ selectedRoleIds: ["viewer", "editor"] })).toBe(true);
    expect(newUserNeedsRoleUpdate({ selectedRoleIds: [] })).toBe(true);
  });
});
