import { describe, expect, it } from "bun:test";
import {
  resolveEnvironmentFieldsAccess,
  toFieldEntries,
} from "./environment-access.logic";

/**
 * Behavioral pin for how the manage page exposes an environment's key/value
 * fields. Whether the caller may READ them is decided server-side
 * (`decideEnvironmentFieldsScope`); here, readable fields get the read-only
 * view unless the caller can open the editor.
 */
describe("resolveEnvironmentFieldsAccess", () => {
  it("global environment manager edits an unlocked environment", () => {
    expect(
      resolveEnvironmentFieldsAccess({ canManage: true, isLocked: false, fieldsHidden: false }),
    ).toBe("edit");
  });

  it("owning-team member (team grant) edits an unlocked environment", () => {
    // A team grant resolves to the same per-instance canManage verdict.
    expect(
      resolveEnvironmentFieldsAccess({ canManage: true, isLocked: false, fieldsHidden: false }),
    ).toBe("edit");
  });

  it("team user who can attach systems but does not own the environment gets the read-only view", () => {
    expect(
      resolveEnvironmentFieldsAccess({ canManage: false, isLocked: false, fieldsHidden: false }),
    ).toBe("view");
  });

  it("a manager of a GitOps-locked environment still gets the read-only view", () => {
    expect(
      resolveEnvironmentFieldsAccess({ canManage: true, isLocked: true, fieldsHidden: false }),
    ).toBe("view");
  });

  it("a non-manager of a locked environment gets the read-only view", () => {
    expect(
      resolveEnvironmentFieldsAccess({ canManage: false, isLocked: true, fieldsHidden: false }),
    ).toBe("view");
  });
});

describe("resolveEnvironmentFieldsAccess when the server withheld the fields", () => {
  it("a user who cannot attach (fieldsHidden) gets no fields action", () => {
    expect(
      resolveEnvironmentFieldsAccess({
        canManage: false,
        isLocked: false,
        fieldsHidden: true,
      }),
    ).toBe("none");
  });

  it("a manager of a locked environment with hidden fields gets no fields action", () => {
    expect(
      resolveEnvironmentFieldsAccess({
        canManage: true,
        isLocked: true,
        fieldsHidden: true,
      }),
    ).toBe("none");
  });
});

describe("toFieldEntries", () => {
  it("returns no rows for null/undefined/empty metadata", () => {
    expect(toFieldEntries(null)).toEqual([]);
    expect(toFieldEntries(undefined)).toEqual([]);
    expect(toFieldEntries({})).toEqual([]);
  });

  it("sorts by key and keeps string values verbatim", () => {
    expect(toFieldEntries({ region: "eu", baseUrl: "https://x" })).toEqual([
      { key: "baseUrl", value: "https://x" },
      { key: "region", value: "eu" },
    ]);
  });

  it("JSON-encodes non-string values instead of dropping them", () => {
    expect(toFieldEntries({ port: 443, tls: true, tags: ["a"] })).toEqual([
      { key: "port", value: "443" },
      { key: "tags", value: '["a"]' },
      { key: "tls", value: "true" },
    ]);
  });
});
