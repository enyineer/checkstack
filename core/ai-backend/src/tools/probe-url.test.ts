import { describe, expect, test } from "bun:test";
import type { AuthUser, RpcClient } from "@checkstack/backend-api";
import { createProbeUrlTool } from "./probe-url";
import { stubRpcClient } from "@checkstack/test-utils-backend";

const principal: AuthUser = {
  type: "user",
  id: "u1",
  accessRules: ["ai.chat.read"],
};

// probeUrl never touches the RPC client (it only issues an outbound fetch), so a
// never-called stub satisfies the user-scoped `rpcClient` arg of `execute`.
const rpcClient = stubRpcClient({
  forPlugin: () => {
    throw new Error("probeUrl must not call the RPC client");
  },
});

describe("ai.probeUrl tool", () => {
  test("needs the operator's yes and is not offered to an unattended run", () => {
    const tool = createProbeUrlTool();
    expect(tool.id).toBe("probeUrl");
    expect(tool.effect).toBe("mutate");
    expect(tool.transports).toEqual(["chat", "mcp"]);
    expect(tool.requiredAccessRules).toEqual(["ai.chat.read"]);
  });

  test("refuses an internal/loopback target before any network call", async () => {
    const tool = createProbeUrlTool();
    await expect(
      tool.execute({ input: { url: "http://localhost:8080/", method: "GET" }, principal, rpcClient }),
    ).rejects.toThrow(/loopback|internal/);
  });

  test("refuses the cloud metadata IP before any network call", async () => {
    const tool = createProbeUrlTool();
    await expect(
      tool.execute({
        input: { url: "http://169.254.169.254/latest/meta-data", method: "GET" },
        principal,
        rpcClient,
      }),
    ).rejects.toThrow(/private\/reserved/);
  });

  test("refuses a non-http(s) scheme", async () => {
    const tool = createProbeUrlTool();
    await expect(
      tool.execute({ input: { url: "file:///etc/passwd", method: "GET" }, principal, rpcClient }),
    ).rejects.toThrow(/http and https/);
  });

  test("refuses an IPv4-mapped hex metadata literal before any network call", async () => {
    let fetched = false;
    const tool = createProbeUrlTool({
      fetchImpl: (async () => {
        fetched = true;
        return new Response("secret");
      }) as unknown as typeof fetch,
    });
    await expect(
      tool.execute({
        input: { url: "http://[::ffff:169.254.169.254]/latest/meta-data", method: "GET" },
        principal,
        rpcClient,
      }),
    ).rejects.toThrow(/private\/reserved/);
    expect(fetched).toBe(false);
  });

  test("refuses a hostname resolving to a NAT64 / hex-mapped private address", async () => {
    for (const address of ["64:ff9b::a9fe:a9fe", "::ffff:a9fe:a9fe", "10.0.0.5"]) {
      let fetched = false;
      const tool = createProbeUrlTool({
        lookupFn: async () => [{ address, family: address.includes(":") ? 6 : 4 }],
        fetchImpl: (async () => {
          fetched = true;
          return new Response("secret");
        }) as unknown as typeof fetch,
      });
      await expect(
        tool.execute({
          input: { url: "http://rebind.example/", method: "GET" },
          principal,
          rpcClient,
        }),
      ).rejects.toThrow(/private\/reserved/);
      expect(fetched).toBe(false);
    }
  });

  test("probes a public host and reports a 3xx without following it", async () => {
    const seen: string[] = [];
    const tool = createProbeUrlTool({
      lookupFn: async () => [{ address: "93.184.216.34", family: 4 }],
      fetchImpl: (async (input: RequestInfo | URL) => {
        seen.push(String(input));
        return new Response(null, {
          status: 302,
          headers: { location: "http://169.254.169.254/" },
        });
      }) as unknown as typeof fetch,
    });
    const out = await tool.execute({
      input: { url: "https://public.example/status", method: "GET" },
      principal,
      rpcClient,
    });
    expect(seen).toEqual(["https://public.example/status"]);
    expect(out.status).toBe(302);
    expect(out.redirected).toBe(true);
    expect(out.location).toBe("http://169.254.169.254/");
  });
});
