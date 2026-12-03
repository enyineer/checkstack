import { describe, expect, it } from "bun:test";
import {
  resolveEnvironmentFieldsAccess,
  toFieldEntries,
} from "./environment-access.logic";

/**
 * Behavioral pin for who sees an environment's key/value fields on the
 * manage page. The backend read (`listEnvironments`) is public and attaching
 * a system needs only MANAGE on the system, so every principal that can see
 * the row must at least get the read-only view; only a manager of an unlocked
 * environment gets the editor.
 */
describe("resolveEnvironmentFieldsAccess", () => {
  it("global environment manager edits an unlocked environment", () => {
    expect(
      resolveEnvironmentFieldsAccess({ canManage: true, isLocked: false }),
    ).toBe("edit");
  });

  it("owning-team member (team grant) edits an unlocked environment", () => {
    // A team grant resolves to the same per-instance canManage verdict.
    expect(
      resolveEnvironmentFieldsAccess({ canManage: true, isLocked: false }),
    ).toBe("edit");
  });

  it("team user who can attach systems but does not own the environment gets the read-only view", () => {
    expect(
      resolveEnvironmentFieldsAccess({ canManage: false, isLocked: false }),
    ).toBe("view");
  });

  it("a manager of a GitOps-locked environment still gets the read-only view", () => {
    expect(
      resolveEnvironmentFieldsAccess({ canManage: true, isLocked: true }),
    ).toBe("view");
  });

  it("a non-manager of a locked environment gets the read-only view", () => {
    expect(
      resolveEnvironmentFieldsAccess({ canManage: false, isLocked: true }),
    ).toBe("view");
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
