import { describe, expect, it } from "bun:test";
import { versionRequest } from "./rpc-api";

describe("versionRequest", () => {
  it("re-addresses an unversioned RPC POST with a buffered (non-stream) body", async () => {
    const original = new Request("http://localhost:3100/api/auth/getOnboardingStatus", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ json: {} }),
    });
    const rewritten = await versionRequest({ input: original, apiBasePath: "/api" });
    expect(rewritten).toBeInstanceOf(Request);
    const request = rewritten as Request;
    expect(new URL(request.url).pathname).toBe("/api/auth/v1/getOnboardingStatus");
    expect(request.method).toBe("POST");
    expect(request.headers.get("content-type")).toBe("application/json");
    expect(await request.text()).toBe(JSON.stringify({ json: {} }));
  });

  it("does not attach a body to a GET", async () => {
    const original = new Request("http://localhost:3100/api/catalog/listSystems?data=1");
    const request = (await versionRequest({ input: original, apiBasePath: "/api" })) as Request;
    expect(new URL(request.url).pathname).toBe("/api/catalog/v1/listSystems");
    expect(request.body).toBeNull();
  });

  it("passes an already-versioned request through unchanged", async () => {
    const original = new Request("http://localhost:3100/api/catalog/v1/listSystems", { method: "POST", body: "{}" });
    expect(await versionRequest({ input: original, apiBasePath: "/api" })).toBe(original);
  });

  it("passes non-API requests through unchanged", async () => {
    const original = new Request("http://localhost:3100/assets/app.js");
    expect(await versionRequest({ input: original, apiBasePath: "/api" })).toBe(original);
  });
});
