import { afterAll, beforeAll, expect, it } from "bun:test";
import {
  describeItInProcess,
  runProbe,
  startTestHttpServer,
  type TestHttpServer,
} from "@checkstack/test-utils-backend";
import { createMockLogger } from "@checkstack/test-utils-backend";
import { ExpiryCollector } from "./expiry-collector";
import { rdapExampleCom } from "./fixtures";
import { DomainHealthCheckStrategy } from "./strategy";

// The REAL strategy (guarded fetch, real HTTP) against a local stub RDAP
// registry that also serves the IANA bootstrap document.

let server: TestHttpServer;
const collector = new ExpiryCollector();

beforeAll(() => {
  server = startTestHttpServer({
    handler: (request) => {
      const { pathname } = new URL(request.url);
      if (pathname === "/dns.json") {
        return Response.json({ services: [[["test"], [`${server.url}/rdap/`]]] });
      }
      if (pathname === "/rdap/domain/example.test") return Response.json(rdapExampleCom);
      if (pathname === "/rdap/domain/gone.test") return Response.json({}, { status: 404 });
      if (pathname === "/rdap/domain/limited.test") return new Response("slow down", { status: 429 });
      return new Response("nope", { status: 500 });
    },
  });
});
afterAll(async () => {
  await server.stop();
});

function probe({ domain, rules, rdapServerUrl }: { domain: string; rules?: unknown; rdapServerUrl?: string }) {
  return runProbe({
    strategy: new DomainHealthCheckStrategy({
      logger: createMockLogger(),
      bootstrapUrl: `${server.url}/dns.json`,
    }),
    strategyConfig: { timeout: 5000, ...(rdapServerUrl ? { rdapServerUrl } : {}) },
    collector,
    collectorConfig: { domain },
    rules,
  });
}

describeItInProcess("Domain expiry strategy + expiry collector (stub RDAP)", () => {
  it("bootstrap -> RDAP: expiry, registrar, statuses and nameservers are assertable", async () => {
    server.clear();
    const outcome = await probe({
      domain: "example.test",
      rules: [
        { field: "registered", operator: "isTrue" },
        { field: "daysRemaining", operator: "greaterThan", value: 30 },
        { field: "statuses", operator: "includes", value: "client transfer prohibited" },
      ],
    });
    expect(outcome.transportFailure).toBeUndefined();
    expect(outcome.result?.registrar).toContain("Internet Assigned Numbers");
    expect(outcome.result?.nameservers).toEqual(["a.iana-servers.net", "b.iana-servers.net"]);
    expect(outcome.verdict).toBe("healthy");
    expect(server.requests.map((r) => r.path)).toEqual(["/dns.json", "/rdap/domain/example.test"]);
  });

  it("a 404 from the registry is 'not registered', and a rule decides health", async () => {
    const outcome = await probe({ domain: "gone.test", rules: [{ field: "registered", operator: "isTrue" }] });
    expect(outcome.transportFailure).toBeUndefined();
    expect(outcome.result?.registered).toBe(false);
    expect(outcome.verdict).not.toBe("healthy");
  });

  it("a rate-limited or failing registry is a transport failure", async () => {
    expect((await probe({ domain: "limited.test" })).transportFailure).toContain("429");
    expect((await probe({ domain: "other.test" })).transportFailure).toContain("500");
  });

  it("an unreachable RDAP server is a transport failure", async () => {
    const outcome = await probe({ domain: "example.test", rdapServerUrl: "http://127.0.0.1:1/" });
    expect(outcome.transportFailure).toBeTruthy();
    expect(outcome.verdict).toBe("unhealthy");
  });
});
