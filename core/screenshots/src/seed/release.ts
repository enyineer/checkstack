import { mkdtemp } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import type { CheckstackClient } from "@checkstack/sdk";
import { extractErrorMessage } from "@checkstack/common";
import { BASE_URL } from "../config.ts";
import {
  GITHUB_ORG,
  GITHUB_REPO,
  UPSTREAM_ORIGIN,
  startUpstream,
  type Upstream,
  type UpstreamContent,
} from "./release-upstream.ts";

/**
 * Extra seed for the "What's new in 1.0" release shots, on top of the base demo
 * world: the signals (log, metric and trace streams fed through the real push
 * endpoints), team ownership of systems, a Backstage catalog and a GitHub
 * GitOps repository (served by the local stand-in in `release-upstream.ts`),
 * large-file storage, and the outbound network settings.
 *
 * Everything goes through the RPC API or the public ingest endpoints. The one
 * exception is noted where it happens (there is none today).
 */

const HOUR = 3_600_000;
const MINUTE = 60_000;

/** A small deterministic generator, so the shots are the same on every run. */
function rng({ seed }: { seed: number }): () => number {
  let state = seed;
  return () => {
    state = (state * 1_664_525 + 1_013_904_223) % 4_294_967_296;
    return state / 4_294_967_296;
  };
}

function hex({ next, length }: { next: () => number; length: number }): string {
  let out = "";
  while (out.length < length) out += Math.floor(next() * 16).toString(16);
  return out;
}

export interface ReleaseHandle {
  upstream: Upstream;
}

async function sleep({ ms }: { ms: number }): Promise<void> {
  await new Promise((resolve) => setTimeout(resolve, ms));
}

/** POST a batch to a push endpoint with the source's bearer token. */
async function pushBatch({
  endpoint,
  token,
  body,
  ndjson,
}: {
  endpoint: string;
  token: string;
  body: string;
  ndjson: boolean;
}): Promise<void> {
  const res = await fetch(`${BASE_URL}${endpoint}`, {
    method: "POST",
    headers: {
      authorization: `Bearer ${token}`,
      "content-type": ndjson ? "application/x-ndjson" : "application/json",
    },
    body,
  });
  if (res.status !== 202) {
    throw new Error(`Push to ${endpoint} failed: ${res.status} ${await res.text()}`);
  }
}

function chunk<T>({ items, size }: { items: readonly T[]; size: number }): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < items.length; i += size) out.push(items.slice(i, i + size));
  return out;
}

interface Streams {
  logs: { streamId: string; token: string };
  metrics: { streamId: string; token: string };
  traces: { streamId: string; token: string };
}

/** Create the three streams of the checkout path and a push source for each. */
async function createStreams({
  client,
  productionId,
  systemIds,
}: {
  client: CheckstackClient;
  productionId: string;
  systemIds: readonly string[];
}): Promise<Streams> {
  const logStream = await client.logstream.createStream({
    name: "Checkout API logs",
    description: "Application logs of the checkout path (production).",
    environmentId: productionId,
  });
  const metricStream = await client.metricstream.createStream({
    name: "Checkout API metrics",
    description: "Request rate, errors, latency and pool saturation (production).",
    environmentId: productionId,
  });
  const traceStream = await client.tracestream.createStream({
    name: "Checkout API traces",
    description: "Distributed traces of checkout requests (production).",
    environmentId: productionId,
  });

  const source = async ({
    typeId,
    signal,
    streamId,
    name,
  }: {
    typeId: string;
    signal: "logs" | "metrics" | "traces";
    streamId: string;
    name: string;
  }): Promise<{ streamId: string; token: string }> => {
    const created = await client.telemetry.createSource({
      sourceTypeId: typeId,
      name,
      config: {},
      bindings: [{ signal, streamId }],
      enabled: true,
    });
    if (!created.push) throw new Error(`Source ${name} minted no push token`);
    return { streamId, token: created.push.token };
  };

  const logs = await source({
    typeId: "logstream.push",
    signal: "logs",
    streamId: logStream.id,
    name: "Checkout API (OTLP and JSON)",
  });
  const metrics = await source({
    typeId: "metricstream.push",
    signal: "metrics",
    streamId: metricStream.id,
    name: "Checkout API (metrics push)",
  });
  const traces = await source({
    typeId: "tracestream.push",
    signal: "traces",
    streamId: traceStream.id,
    name: "Checkout API (OTLP traces)",
  });

  await client.logstream.setSystemLinks({ streamId: logStream.id, systemIds: [...systemIds] });
  await client.metricstream.setSystemLinks({ streamId: metricStream.id, systemIds: [...systemIds] });
  await client.tracestream.setSystemLinks({ streamId: traceStream.id, systemIds: [...systemIds] });
  return { logs, metrics, traces };
}

/**
 * The shape of the last day: quiet and healthy, then a 5xx episode in the
 * last ~3 hours that matches the seeded incident ("Checkout returning 5xx").
 */
function incidentFactor({ at, now }: { at: number; now: number }): number {
  const age = now - at;
  if (age > 3.2 * HOUR) return 0;
  if (age > 2.8 * HOUR) return (3.2 * HOUR - age) / (0.4 * HOUR);
  if (age < 0.4 * HOUR) return age / (0.4 * HOUR);
  return 1;
}

async function pushLogs({
  streams,
  now,
}: {
  streams: Streams;
  now: number;
}): Promise<void> {
  const next = rng({ seed: 11 });
  const traceIds = Array.from({ length: 12 }, () => hex({ next, length: 32 }));
  const routes = ["/v1/cart", "/v1/checkout", "/v1/orders", "/v1/shipping/quote"];
  const lines: string[] = [];
  const add = ({
    at,
    level,
    message,
    attributes,
  }: {
    at: number;
    level: string;
    message: string;
    attributes?: Record<string, unknown>;
  }): void => {
    lines.push(
      JSON.stringify({
        ts: new Date(at).toISOString(),
        level,
        message,
        resource: { "service.name": "checkout-api", "deployment.environment": "production" },
        ...attributes,
      }),
    );
  };
  const orderId = (): string => `ord_${hex({ next, length: 8 })}`;

  for (let at = now - 23.5 * HOUR; at < now; at += 2.1 * MINUTE) {
    const factor = incidentFactor({ at, now });
    const route = routes[Math.floor(next() * routes.length)] as string;
    const ms = Math.round(60 + next() * 90 + factor * 700 * next());
    add({
      at,
      level: "info",
      message: `${route === "/v1/checkout" ? "POST" : "GET"} ${route} 200 ${ms}ms`,
      attributes: { route, durationMs: ms },
    });
    if (next() < 0.35) {
      add({
        at: at + 4000,
        level: "info",
        message: `payment authorized for order ${orderId()} amount ${(10 + Math.floor(next() * 190)).toString()} EUR`,
      });
    }
    if (next() < 0.06 + factor * 0.4) {
      add({
        at: at + 9000,
        level: "warn",
        message: `retrying idempotent request attempt ${1 + Math.floor(next() * 3)} order ${orderId()}`,
      });
    }
    if (factor > 0 && next() < 0.55 * factor) {
      const trace = traceIds[Math.floor(next() * traceIds.length)] as string;
      add({
        at: at + 15_000,
        level: "error",
        message: "upstream timeout calling payments-service after 3000ms",
        attributes: { traceId: trace, route: "/v1/checkout" },
      });
      if (next() < 0.4) {
        add({
          at: at + 16_000,
          level: "error",
          message: `connection pool exhausted: ${48}/48 connections in use`,
          attributes: { traceId: trace },
        });
      }
    }
  }
  for (const batch of chunk({ items: lines, size: 400 })) {
    await pushBatch({
      endpoint: "/api/logstream/ingest",
      token: streams.logs.token,
      body: batch.join("\n"),
      ndjson: true,
    });
  }
}

async function pushMetrics({
  streams,
  now,
}: {
  streams: Streams;
  now: number;
}): Promise<void> {
  const next = rng({ seed: 29 });
  const records: string[] = [];
  const point = ({
    name,
    value,
    at,
    unit,
    labels,
  }: {
    name: string;
    value: number;
    at: number;
    unit?: string;
    labels?: Record<string, string>;
  }): void => {
    records.push(
      JSON.stringify({
        name,
        type: "gauge",
        value: Math.round(value * 100) / 100,
        unit,
        labels: { service: "checkout-api", ...labels },
        ts: new Date(at).toISOString(),
      }),
    );
  };
  for (let at = now - 23.5 * HOUR; at <= now; at += 5 * MINUTE) {
    const hourOfDay = new Date(at).getUTCHours() + new Date(at).getUTCMinutes() / 60;
    const daily = 0.65 + 0.35 * Math.sin(((hourOfDay - 6) / 24) * Math.PI * 2);
    const factor = incidentFactor({ at, now });
    point({
      name: "http_requests_per_second",
      value: 80 + 140 * daily + next() * 12,
      at,
      unit: "req/s",
    });
    point({
      name: "http_error_rate",
      value: 0.2 + next() * 0.25 + factor * (4.5 + next() * 2.5),
      at,
      unit: "%",
    });
    for (const instance of ["checkout-api-0", "checkout-api-1", "checkout-api-2"]) {
      point({
        name: "http_request_duration_p95",
        value: 150 + next() * 40 + factor * (520 + next() * 220),
        at,
        unit: "ms",
        labels: { instance },
      });
      point({
        name: "db_pool_in_use",
        value: Math.min(48, 14 + daily * 9 + next() * 3 + factor * 30),
        at,
        labels: { instance, pool: "orders" },
      });
    }
  }
  for (const batch of chunk({ items: records, size: 500 })) {
    await pushBatch({
      endpoint: "/api/metricstream/ingest",
      token: streams.metrics.token,
      body: batch.join("\n"),
      ndjson: true,
    });
  }
}

async function pushTraces({
  streams,
  now,
}: {
  streams: Streams;
  now: number;
}): Promise<void> {
  const next = rng({ seed: 47 });
  const spans: Record<string, unknown>[] = [];
  const span = ({
    traceId,
    parent,
    name,
    service,
    kind,
    start,
    durationMs,
    error,
    attributes,
  }: {
    traceId: string;
    parent?: string;
    name: string;
    service: string;
    kind: "server" | "client" | "internal";
    start: number;
    durationMs: number;
    error?: string;
    attributes?: Record<string, unknown>;
  }): string => {
    const spanId = hex({ next, length: 16 });
    spans.push({
      traceId,
      spanId,
      parentSpanId: parent,
      name,
      kind,
      serviceName: service,
      startTs: new Date(start).toISOString(),
      durationMs,
      statusCode: error ? "error" : "ok",
      statusMessage: error,
      attributes,
    });
    return spanId;
  };

  for (let at = now - 23 * HOUR; at < now - 2 * MINUTE; at += 11 * MINUTE) {
    const factor = incidentFactor({ at, now });
    const failing = factor > 0 && next() < 0.5 * factor;
    const traceId = hex({ next, length: 32 });
    const total = Math.round(180 + next() * 90 + (failing ? 2900 : factor * 500 * next()));
    const root = span({
      traceId,
      name: "POST /v1/checkout",
      service: "checkout-api",
      kind: "server",
      start: at,
      durationMs: total,
      error: failing ? "upstream timeout" : undefined,
      attributes: { "http.method": "POST", "http.route": "/v1/checkout", "http.status_code": failing ? 504 : 201 },
    });
    span({
      traceId,
      parent: root,
      name: "SELECT cart",
      service: "checkout-api",
      kind: "client",
      start: at + 4,
      durationMs: 9 + Math.round(next() * 8),
      attributes: { "db.system": "postgresql", "db.statement": "SELECT * FROM carts WHERE id = $1" },
    });
    const authorize = span({
      traceId,
      parent: root,
      name: "payments.Authorize",
      service: "checkout-api",
      kind: "client",
      start: at + 30,
      durationMs: failing ? 3000 : total - 90,
      error: failing ? "deadline exceeded" : undefined,
    });
    span({
      traceId,
      parent: authorize,
      name: "payments.Authorize",
      service: "payments-service",
      kind: "server",
      start: at + 38,
      durationMs: failing ? 2950 : total - 110,
      error: failing ? "context deadline exceeded" : undefined,
    });
    if (!failing) {
      span({
        traceId,
        parent: root,
        name: "INSERT order",
        service: "checkout-api",
        kind: "client",
        start: at + total - 50,
        durationMs: 12 + Math.round(next() * 10),
        attributes: { "db.system": "postgresql", "db.statement": "INSERT INTO orders (...) VALUES (...)" },
      });
    }
  }
  for (const batch of chunk({ items: spans, size: 250 })) {
    await pushBatch({
      endpoint: "/api/tracestream/ingest",
      token: streams.traces.token,
      body: JSON.stringify({ spans: batch }),
      ndjson: false,
    });
  }
}

/** Wait until the push pipeline has flushed (a stream shows data), not for a fixed time. */
async function waitForSignals({
  client,
  streams,
}: {
  client: CheckstackClient;
  streams: Streams;
}): Promise<void> {
  const deadline = Date.now() + 60_000;
  while (Date.now() < deadline) {
    const [logs, metrics, traces] = await Promise.all([
      client.logstream.searchEvents({ streamId: streams.logs.streamId, limit: 1 }),
      client.metricstream.listMetricNames({ streamId: streams.metrics.streamId }),
      client.tracestream.searchTraces({
        streamId: streams.traces.streamId,
        from: new Date(Date.now() - 26 * HOUR),
        to: new Date(),
        limit: 1,
      }),
    ]);
    const haveLogs = (logs.events?.length ?? 0) > 0;
    const haveMetrics = (metrics.names?.length ?? 0) > 0;
    const haveTraces = (traces.traces?.length ?? 0) > 0;
    if (haveLogs && haveMetrics && haveTraces) return;
    await sleep({ ms: 1000 });
  }
  throw new Error("Pushed signals never became searchable");
}

async function seedTeamOwnership({
  client,
  systemIdByName,
}: {
  client: CheckstackClient;
  systemIdByName: ReadonlyMap<string, string>;
}): Promise<void> {
  const teams = await client.auth.getTeams();
  const team = (name: string): string => {
    const found = teams.find((t) => t.name === name);
    if (!found) throw new Error(`Seed team ${name} is missing`);
    return found.id;
  };
  const owned: Array<{ team: string; systems: string[]; viewer?: string[] }> = [
    { team: "Payments", systems: ["checkout-api", "payments-service"] },
    { team: "Platform", systems: ["postgres-primary", "auth-service", "redis-cache"] },
    { team: "Storefront", systems: ["web-storefront", "search-service"] },
  ];
  for (const { team: teamName, systems } of owned) {
    for (const systemName of systems) {
      const objectId = systemIdByName.get(systemName);
      if (!objectId) continue;
      await client.auth.writeRelation({
        objectType: "catalog.system",
        objectId,
        teamId: team(teamName),
        relation: "owner",
      });
    }
  }
  // Platform can also operate the checkout path's database during an incident.
  const checkout = systemIdByName.get("checkout-api");
  if (checkout) {
    await client.auth.writeRelation({
      objectType: "catalog.system",
      objectId: checkout,
      teamId: team("Platform"),
      relation: "responder",
    });
  }
}

const COMPONENTS = [
  { name: "checkout-api", title: "Checkout API", description: "Public checkout and cart API.", owner: "payments", system: "checkout-api" },
  { name: "payments-service", title: "Payments service", description: "Charges cards and reconciles ledgers.", owner: "payments", system: "payments-service" },
  { name: "web-storefront", title: "Web storefront", description: "Customer-facing storefront.", owner: "storefront", system: "web-storefront" },
  { name: "search-service", title: "Search service", description: "Product search and suggestions.", owner: "storefront", system: "search-service" },
  { name: "auth-service", title: "Auth service", description: "Sign-in and session tokens.", owner: "platform", system: "auth-service" },
] as const;

const BACKSTAGE_PEOPLE = [
  { name: "priya.nair", email: "priya@acme.dev", group: "payments" },
  { name: "marcus.weber", email: "marcus@acme.dev", group: "payments" },
  { name: "sofia.alvarez", email: "sofia@acme.dev", group: "payments" },
  { name: "hannah.lindqvist", email: "hannah@acme.dev", group: "platform" },
  { name: "tomas.novak", email: "tomas@acme.dev", group: "platform" },
  { name: "mei.tanaka", email: "mei@acme.dev", group: "storefront" },
] as const;

const MANIFESTS: Record<string, string> = {
  ".checkstack/groups/edge.yaml": `apiVersion: checkstack.dev/v1
kind: Group
metadata:
  name: edge
  title: Edge and delivery
spec: {}
`,
  ".checkstack/groups/data.yaml": `apiVersion: checkstack.dev/v1
kind: Group
metadata:
  name: data-platform
  title: Data platform
spec: {}
`,
  ".checkstack/environments/canary.yaml": `apiVersion: checkstack.dev/v1
kind: Environment
metadata:
  name: canary
  title: Canary
  description: Ten percent of production traffic
spec: {}
`,
};

/** Throwaway root CA, generated once per run with openssl (no key is kept). */
async function generateRootCa({ name }: { name: string }): Promise<string> {
  const dir = await mkdtemp(path.join(tmpdir(), "shots-ca-"));
  const proc = Bun.spawn({
    cmd: [
      "openssl",
      "req",
      "-x509",
      "-newkey",
      "rsa:2048",
      "-nodes",
      "-keyout",
      path.join(dir, "key.pem"),
      "-out",
      path.join(dir, "cert.pem"),
      "-days",
      "3650",
      "-subj",
      `/O=Acme Corp/CN=${name}`,
    ],
    stdout: "ignore",
    stderr: "ignore",
  });
  if ((await proc.exited) !== 0) throw new Error("openssl could not create a certificate");
  return await Bun.file(path.join(dir, "cert.pem")).text();
}

async function seedOutboundNetwork({
  client,
}: {
  client: CheckstackClient;
}): Promise<void> {
  const [rootCa, proxyCa] = await Promise.all([
    generateRootCa({ name: "Acme Internal Root CA" }),
    generateRootCa({ name: "Acme Egress Proxy CA" }),
  ]);
  await client["outbound-proxy"].updateOutboundProxySettings({
    proxyUrl: "http://egress-proxy.acme.example:3128",
    noProxy: "localhost, 127.0.0.1, .internal, .acme.example",
    trustedCertificates: [
      { id: crypto.randomUUID(), name: "Acme Internal Root CA", pem: rootCa },
      { id: crypto.randomUUID(), name: "Egress proxy CA", pem: proxyCa },
    ],
    mirrorRules: [
      {
        id: crypto.randomUUID(),
        name: "npm packages via Artifactory",
        enabled: true,
        match: "https://registry.npmjs.org",
        replaceWith: "https://artifactory.acme.example/artifactory/api/npm/npm-remote",
        credentialsScheme: "bearer",
      },
      {
        id: crypto.randomUUID(),
        name: "GitHub releases via mirror",
        enabled: true,
        match: "https://github.com/enyineer/checkstack/releases",
        replaceWith: "https://mirror.acme.example/github/checkstack/releases",
        credentialsScheme: "basic",
      },
    ],
    allowDirectFallback: false,
  });
}

async function seedStorage({
  client,
}: {
  client: CheckstackClient;
}): Promise<void> {
  const directory = await mkdtemp(path.join(tmpdir(), "shots-storage-"));
  const overview = await client.storage.getOverview();
  const local = overview.adapters.find((a) => a.id.includes("local"));
  if (!local) throw new Error("No local-folder storage adapter is installed");
  await client.storage.saveAdapterConfig({ adapterId: local.id, config: { directory } });
  await client.storage.testAdapter({ adapterId: local.id });
  await client.storage.selectAdapter({ sizeClass: "large", adapterId: local.id });
}

/** Resolve a system id by its name. */
async function systemsByName({
  client,
}: {
  client: CheckstackClient;
}): Promise<Map<string, string>> {
  const { systems } = await client.catalog.listSystems();
  return new Map(systems.map((s) => [s.name, s.id]));
}

export async function seedRelease({
  client,
}: {
  client: CheckstackClient;
}): Promise<ReleaseHandle> {
  const now = Date.now();
  const systemIdByName = await systemsByName({ client });
  const environments = await client.catalog.listEnvironments();
  const production = environments.find((e) => e.name === "production");
  if (!production) throw new Error("Seed environment production is missing");

  console.log("  release: team ownership of systems...");
  await seedTeamOwnership({ client, systemIdByName });

  console.log("  release: log, metric and trace streams...");
  const linked = ["checkout-api", "payments-service"].flatMap((name) => {
    const id = systemIdByName.get(name);
    return id ? [id] : [];
  });
  const streams = await createStreams({
    client,
    productionId: production.id,
    systemIds: linked,
  });
  await pushLogs({ streams, now });
  await pushMetrics({ streams, now });
  await pushTraces({ streams, now });
  await waitForSignals({ client, streams });

  console.log("  release: Backstage catalog and GitOps repository...");
  const content: UpstreamContent = {
    components: [
      ...COMPONENTS.map((c) => ({
        name: c.name,
        title: c.title,
        description: c.description,
        owner: c.owner,
        systemId: systemIdByName.get(c.system),
      })),
      // Not in Checkstack yet: the import creates them as systems.
      {
        name: "ledger-service",
        title: "Ledger service",
        description: "Double-entry ledger behind payments.",
        owner: "payments",
        importAsSystem: true,
      },
      {
        name: "notification-gateway",
        title: "Notification gateway",
        description: "Fans out email and push notifications.",
        owner: "platform",
        importAsSystem: true,
      },
    ],
    people: BACKSTAGE_PEOPLE,
    // No Group entities: a Backstage group would make the import create teams
    // named like the demo teams (see the report), so the catalog has none.
    groups: [],
    manifests: MANIFESTS,
  };
  const upstream = startUpstream({ content });

  await client.gitops.createProvider({
    type: "backstage.import",
    config: {
      target: UPSTREAM_ORIGIN,
      displayName: "Acme Backstage",
      authToken: "demo-readonly-catalog-token",
      pathPattern: "catalog",
      syncInterval: 300,
      deletionPolicy: "orphan",
      namespaces: ["default"],
      kinds: ["Component"],
    },
  });
  await client.gitops.createProvider({
    type: "gitops-github.github",
    config: {
      target: `${GITHUB_ORG}/${GITHUB_REPO}`,
      pathPattern: ".checkstack/**/*.yaml",
      authToken: "ghp_demo_not_a_real_token",
      syncInterval: 300,
      deletionPolicy: "orphan",
      baseUrl: UPSTREAM_ORIGIN,
    },
  });
  // Creating a provider already queues its first sync; a second trigger would
  // run two syncs at once.
  await waitForGitOps({ client });

  console.log("  release: storage and outbound network...");
  await seedStorage({ client });
  await seedOutboundNetwork({ client });
  return { upstream };
}

async function waitForGitOps({
  client,
}: {
  client: CheckstackClient;
}): Promise<void> {
  const deadline = Date.now() + 90_000;
  let lastError = "";
  while (Date.now() < deadline) {
    const providers = await client.gitops.listProviders();
    const failed = providers.find((p) => p.lastSyncError);
    if (failed) lastError = `${failed.target}: ${failed.lastSyncError}`;
    if (providers.length >= 2 && providers.every((p) => p.lastSyncAt)) {
      if (failed) throw new Error(`GitOps sync failed: ${extractErrorMessage(lastError)}`);
      return;
    }
    await sleep({ ms: 1000 });
  }
  throw new Error(`GitOps providers never synced ${lastError}`);
}
