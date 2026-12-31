import { afterAll, beforeAll, describe, expect, it } from "bun:test";
import * as http from "node:http";
import * as https from "node:https";
import { AddressInfo } from "node:net";
import { setOutboundTrustProvider } from "@checkstack/backend-api/host";
import { selfSignedTls } from "@checkstack/test-utils-backend";
import { HttpHealthCheckStrategy } from "./strategy";
import { RequestCollector } from "./request-collector";
import { flowConfig, runFlowCheck } from "./flow-test-helpers";

// The flow runs through the REAL strategy (guarded exec) against real local
// sockets. Hostnames like `a.test` resolve to loopback through the injected
// lookup; `metadata.test` resolves to the cloud-metadata address the SSRF guard
// always denies.
const lookup = async (host: string) => [
  { address: host === "metadata.test" ? "169.254.169.254" : "127.0.0.1", family: 4 },
];

interface Seen {
  path: string;
  host: string;
  authorization?: string;
  cookie?: string;
}

function listen(server: http.Server): Promise<number> {
  return new Promise((resolve) => {
    server.listen(0, () => resolve((server.address() as AddressInfo).port));
  });
}

describe("HTTP flow through the guarded strategy", () => {
  const seenA: Seen[] = [];
  const seenB: Seen[] = [];
  let serverA: http.Server;
  let serverB: http.Server;
  let portA = 0;
  let portB = 0;

  const record = (seen: Seen[], req: http.IncomingMessage): void => {
    seen.push({
      path: req.url ?? "",
      host: req.headers.host ?? "",
      authorization: req.headers.authorization,
      cookie: req.headers.cookie,
    });
  };

  beforeAll(async () => {
    serverA = http.createServer((req, res) => {
      record(seenA, req);
      const path = req.url ?? "/";
      if (path === "/login") {
        res.writeHead(200, { "content-type": "application/json", "set-cookie": "sid=abc123; Path=/" });
        res.end(JSON.stringify({ token: "tok-A" }));
      } else if (path === "/to-b") {
        res.writeHead(302, { location: `http://127.0.0.1:${portB}/landing` });
        res.end();
      } else if (path === "/same-origin") {
        res.writeHead(302, { location: "/landing" });
        res.end();
      } else if (path === "/to-metadata") {
        res.writeHead(302, { location: "http://metadata.test/latest" });
        res.end();
      } else {
        res.writeHead(200, { "content-type": "text/plain" });
        res.end("ok");
      }
    });
    serverB = http.createServer((req, res) => {
      record(seenB, req);
      res.writeHead(200);
      res.end("b");
    });
    portA = await listen(serverA);
    portB = await listen(serverB);
  });

  afterAll(() => {
    serverA.close();
    serverB.close();
  });

  const run = ({
    steps,
    strategyConfig = {},
  }: {
    steps: unknown[];
    strategyConfig?: Record<string, unknown>;
  }) => {
    const strategy = new HttpHealthCheckStrategy(lookup);
    return strategy
      .createClient({
        config: {
          timeout: 5000,
          authType: "none",
          ...strategyConfig,
        } as Parameters<typeof strategy.createClient>[0]["config"],
      })
      .then(async (connected) => {
        try {
          return await runFlowCheck({
            client: connected.client,
            config: flowConfig({ steps }),
          });
        } finally {
          await connected.close();
        }
      });
  };

  // `127.0.0.1` and `localhost` are different cookie hosts that both reach the
  // local servers (the injected lookup only feeds the SSRF guard).
  const base = () => `http://127.0.0.1:${portA}`;

  it("refuses a step whose host resolves to the metadata address, keeping earlier steps", async () => {
    seenA.length = 0;
    const outcome = await run({
      steps: [
        { type: "request", id: "ok", name: "Ok", url: `${base()}/ok` },
        { type: "request", id: "evil", name: "Evil", url: "http://metadata.test/latest" },
        { type: "request", id: "after", name: "After", url: `${base()}/after` },
      ],
    });
    expect(outcome.error).toBeDefined();
    expect(outcome.result).toMatchObject({
      failedStep: "evil",
      failureClass: "transport",
      stepsPassed: 1,
      "steps.ok.statusCode": 200,
      "steps.after.skipped": true,
    });
    expect(seenA.map((seen) => seen.path)).toEqual(["/ok"]);
  });

  it("refuses a redirect hop to the metadata address", async () => {
    const outcome = await run({
      steps: [{ type: "request", id: "r", name: "R", url: `${base()}/to-metadata` }],
    });
    expect(outcome.error).toBeDefined();
    expect(outcome.result.failureClass).toBe("transport");
    expect(String(outcome.error && JSON.stringify(outcome.error))).toMatch(/metadata\.test|refus|denied|blocked/i);
  });

  it("carries a cookie over real sockets and scopes it to the host", async () => {
    seenA.length = 0;
    const outcome = await run({
      steps: [
        { type: "request", id: "login", name: "Login", url: `${base()}/login` },
        { type: "request", id: "same", name: "Same", url: `${base()}/page` },
        { type: "request", id: "other", name: "Other", url: `http://localhost:${portA}/page` },
      ],
    });
    expect(outcome.verdict).toBe("healthy");
    expect(seenA[1]?.cookie).toBe("sid=abc123");
    expect(seenA[2]?.cookie).toBeUndefined();
  });

  it("sends the strategy's bearer token to the flow's origin and strips it on a cross-origin redirect", async () => {
    seenA.length = 0;
    seenB.length = 0;
    const outcome = await run({
      strategyConfig: { authType: "token", authToken: "strategy-token" },
      steps: [
        {
          type: "request",
          id: "go",
          name: "Go",
          url: `${base()}/to-b`,
          headers: [{ name: "X-Trace", value: "1" }],
        },
        { type: "request", id: "direct", name: "Direct", url: `http://127.0.0.1:${portB}/direct` },
      ],
    });
    expect(outcome.verdict).toBe("healthy");
    expect(seenA[0]?.authorization).toBe("Bearer strategy-token");
    // Redirected to a different origin: no credentials.
    expect(seenB[0]?.path).toBe("/landing");
    expect(seenB[0]?.authorization).toBeUndefined();
    // A later step on another origin does not get the strategy's token either.
    expect(seenB[1]?.path).toBe("/direct");
    expect(seenB[1]?.authorization).toBeUndefined();
  });

  it("strips a user Authorization header on a cross-origin redirect but keeps it same-origin", async () => {
    seenA.length = 0;
    seenB.length = 0;
    await run({
      steps: [
        {
          type: "request",
          id: "x",
          name: "X",
          url: `${base()}/to-b`,
          headers: [{ name: "Authorization", value: "Bearer user-token" }],
        },
        {
          type: "request",
          id: "y",
          name: "Y",
          url: `${base()}/same-origin`,
          headers: [{ name: "Authorization", value: "Bearer user-token" }],
        },
      ],
    });
    expect(seenA[0]?.authorization).toBe("Bearer user-token");
    expect(seenB[0]?.authorization).toBeUndefined();
    const landing = seenA.find((seen, index) => index > 0 && seen.path === "/landing");
    expect(landing?.authorization).toBe("Bearer user-token");
  });
});

describe("mTLS client certificate", () => {
  const serverTls = selfSignedTls({ commonName: "localhost", hosts: ["localhost", "127.0.0.1"] });
  const clientTls = selfSignedTls({ commonName: "checkstack-client", hosts: ["localhost"] });
  let server: https.Server;
  let port = 0;
  const loopback = async () => [{ address: "127.0.0.1", family: 4 }];

  beforeAll(async () => {
    server = https.createServer(
      {
        key: serverTls.key,
        cert: serverTls.cert,
        ca: [clientTls.cert],
        requestCert: true,
        rejectUnauthorized: true,
      },
      (req, res) => {
        res.writeHead(200, { "content-type": "text/plain" });
        res.end(`hello ${req.url}`);
      },
    );
    await new Promise<void>((resolve) => server.listen(0, resolve));
    port = (server.address() as AddressInfo).port;
    setOutboundTrustProvider(async () => [serverTls.cert]);
  });

  afterAll(() => {
    setOutboundTrustProvider(undefined);
    server.close();
  });

  const exec = async (extra: Record<string, unknown>) => {
    const strategy = new HttpHealthCheckStrategy(loopback);
    const connected = await strategy.createClient({
      config: { timeout: 5000, authType: "none", ...extra } as Parameters<
        typeof strategy.createClient
      >[0]["config"],
    });
    return connected.client.exec({ url: `https://localhost:${port}/`, method: "GET", timeout: 5000 });
  };

  it("presents the client certificate (the server demands and verifies one)", async () => {
    const response = await exec({ clientCertificate: clientTls.cert, clientKey: clientTls.key });
    expect(response.statusCode).toBe(200);
    expect(response.body).toBe("hello /");
  });

  it("without the certificate the handshake fails (a transport failure)", async () => {
    await expect(exec({})).rejects.toBeDefined();
  });

  it("a certificate without its key (or the reverse) is a config error", () => {
    const strategy = new HttpHealthCheckStrategy();
    expect(strategy.config.schema.safeParse({ clientCertificate: "x" }).success).toBe(false);
    expect(strategy.config.schema.safeParse({ clientKey: "x" }).success).toBe(false);
    expect(
      strategy.config.schema.safeParse({ clientCertificate: "x", clientKey: "y" }).success,
    ).toBe(true);
  });
});

describe("request collector: content hash and body-must-not-contain", () => {
  let server: http.Server;
  let port = 0;
  beforeAll(async () => {
    server = http.createServer((req, res) => {
      res.writeHead(200, { "content-type": "text/plain" });
      res.end(req.url === "/bad" ? "stack trace: NullPointerException" : "hello world");
    });
    port = await listen(server);
  });
  afterAll(() => server.close());

  it("exposes the SHA-256 of the whole body", async () => {
    const strategy = new HttpHealthCheckStrategy(async () => [{ address: "127.0.0.1", family: 4 }]);
    const connected = await strategy.createClient({
      config: { timeout: 5000, authType: "none" } as Parameters<typeof strategy.createClient>[0]["config"],
    });
    const collector = new RequestCollector();
    const outcome = await collector.execute({
      config: collector.config.validate({ url: `http://127.0.0.1:${port}/`, timeout: 5000 }),
      client: connected.client,
      pluginId: "healthcheck-http",
    });
    expect(outcome.result.bodySha256).toBe(
      new Bun.CryptoHasher("sha256").update("hello world").digest("hex"),
    );
    expect(collector.resultContract.toDto().assertable.map((entry) => entry.field)).toContain(
      "bodySha256",
    );
  });
});

describe("only web URLs are requested", () => {
  const file = new URL("strategy.ts", import.meta.url).href;
  const viaProxy = { proxyUrl: "http://127.0.0.1:9" };

  for (const url of [file, "data:text/plain,hi", "s3://bucket/key", "blob:abc"]) {
    for (const config of [{}, viaProxy]) {
      it(`refuses ${url.split(":")[0]}: ${"proxyUrl" in config ? "through a proxy" : "directly"}`, async () => {
        const { client } = await new HttpHealthCheckStrategy(lookup).createClient({ config });
        await expect(client.exec({ url, method: "GET" })).rejects.toThrow(/Only http and https/);
        const collector = new RequestCollector();
        const outcome = await collector.execute({
          config: collector.config.validate({ url, method: "GET" }),
          client,
          pluginId: "healthcheck-http",
        });
        expect(outcome.error).toContain("must start with http:// or https://");
        expect(outcome.result.body).toBe("");
      });
    }
  }

  it("does not follow a proxied redirect to another scheme", async () => {
    const proxy = http.createServer((_request, response) => {
      response.writeHead(302, { location: file });
      response.end();
    });
    const port = await listen(proxy);
    try {
      const { client } = await new HttpHealthCheckStrategy(lookup).createClient({
        config: { proxyUrl: `http://127.0.0.1:${port}` },
      });
      await expect(client.exec({ url: "http://a.test/", method: "GET" })).rejects.toThrow();
    } finally {
      proxy.close();
    }
  });
});
