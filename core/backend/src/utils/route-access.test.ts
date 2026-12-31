import { describe, expect, it } from "bun:test";
import type { AuthUser } from "@checkstack/backend-api";
import { mayWriteOnRoute, privateChannelUserId } from "./route-access";

const person = { type: "user", id: "sam", accessRules: ["*"] } satisfies AuthUser;
const connectedApp = (maxEffect: "read" | "mutate"): AuthUser => ({
  ...person,
  credential: { kind: "oauth-token", scopes: ["*"], grantedRules: ["*"], maxEffect },
});
const may = (user: AuthUser, granted = ["*"]) =>
  mayWriteOnRoute({ user, granted, rule: "pluginmanager.plugin.manage" });

describe("routes outside the RPC middleware", () => {
  it("a write needs the rule and a connection that may write", () => {
    expect(may(person)).toBe(true);
    expect(may(person, ["catalog.system.read"])).toBe(false);
    expect(may(connectedApp("read"))).toBe(false);
    expect(may(connectedApp("mutate"))).toBe(true);
  });

  it("only the person themselves gets private live updates", () => {
    expect(privateChannelUserId({ user: person })).toBe("sam");
    expect(privateChannelUserId({ user: connectedApp("mutate") })).toBeUndefined();
    expect(privateChannelUserId({ user: { type: "service", pluginId: "x" } })).toBeUndefined();
    expect(privateChannelUserId({ user: undefined })).toBeUndefined();
  });
});
