import { describe, expect, it } from "bun:test";
import type { RpcClient } from "@checkstack/backend-api";
import { pickPlatformRpcClient } from "./caller-clients";

function client(name: string): RpcClient & { name: string } {
  return {
    name,
    forPlugin: () => {
      throw new Error("not used");
    },
  };
}

describe("pickPlatformRpcClient", () => {
  const trusted = client("trusted");
  const scoped = client("caller-scoped");

  it("keeps the trusted client only for a service caller", () => {
    expect(
      pickPlatformRpcClient({
        user: { type: "service" },
        trusted,
        callerScoped: () => scoped,
      }),
    ).toBe(trusted);
  });

  it("re-enters as the caller for users, applications and anonymous callers", () => {
    for (const user of [
      { type: "user" as const, id: "u1", accessRules: ["*"] },
      { type: "application" as const, id: "app-1" },
      undefined,
    ]) {
      expect(
        pickPlatformRpcClient({ user, trusted, callerScoped: () => scoped }),
      ).toBe(scoped);
    }
  });
});
