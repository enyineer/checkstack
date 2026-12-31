import { describe, it, expect } from "bun:test";
import { replaceRoleId } from "./service";

describe("replaceRoleId", () => {
  it("replaces the role and removes duplicates", () => {
    expect(
      replaceRoleId({ ids: ["users", "ops", "viewer"], fromRoleId: "users", toRoleId: "viewer" }),
    ).toEqual(["viewer", "ops"]);
  });

  it("leaves other roles alone and is idempotent", () => {
    const once = replaceRoleId({ ids: ["ops"], fromRoleId: "users", toRoleId: "viewer" });
    expect(once).toEqual(["ops"]);
    expect(replaceRoleId({ ids: once, fromRoleId: "users", toRoleId: "viewer" })).toEqual(["ops"]);
  });
});
