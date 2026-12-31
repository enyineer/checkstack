import { describe, expect, it } from "bun:test";
import type { AuthOAuthDefinition } from "./strategy";
import { builtInOAuthProvider, isBuiltInOAuthProvider } from "./host";

describe("AuthOAuthDefinition", () => {
  it("is described by the plugin; the sign-in library's own options are not part of it", () => {
    const generic: AuthOAuthDefinition<{ issuer: string }> = {
      protocol: "generic",
      describe: ({ config }) => ({ clientId: "id", discoveryUrl: config.issuer }),
    };
    expect(generic.describe({ config: { issuer: "https://idp.example" } }).discoveryUrl).toBe(
      "https://idp.example",
    );
    // @ts-expect-error a built-in provider of the sign-in library is not plugin API
    const social: AuthOAuthDefinition = { protocol: "social" };
    expect(isBuiltInOAuthProvider({ definition: social })).toBe(false);
  });

  it("recognizes only the host's own marker as a built-in provider", () => {
    expect(isBuiltInOAuthProvider({ definition: builtInOAuthProvider() })).toBe(true);
    expect(() => builtInOAuthProvider().describe({ config: {} })).toThrow("sign-in library");
  });
});
