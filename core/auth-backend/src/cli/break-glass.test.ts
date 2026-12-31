import { describe, expect, it } from "bun:test";
import { parseBreakGlassArgs } from "./break-glass";

describe("parseBreakGlassArgs", () => {
  it("parses each command", () => {
    expect(parseBreakGlassArgs({ args: ["enable-password-login"] })).toEqual({
      command: "enable-password-login",
    });
    expect(parseBreakGlassArgs({ args: ["list-link-requests"] })).toEqual({
      command: "list-link-requests",
    });
    expect(parseBreakGlassArgs({ args: ["approve-link", "req-1"] })).toEqual({
      command: "approve-link",
      requestId: "req-1",
    });
  });

  it("rejects unknown commands and a missing request id", () => {
    expect(parseBreakGlassArgs({ args: [] })).toBeUndefined();
    expect(parseBreakGlassArgs({ args: ["drop-database"] })).toBeUndefined();
    expect(parseBreakGlassArgs({ args: ["approve-link"] })).toBeUndefined();
  });
});
