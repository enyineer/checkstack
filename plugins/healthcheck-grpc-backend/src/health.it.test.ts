import { afterAll, beforeAll, describe, expect, it } from "bun:test";
import * as grpc from "@grpc/grpc-js";
import { describeItInProcess, freePort, runProbe } from "@checkstack/test-utils-backend";
import { HealthCollector } from "./health-collector";
import { GrpcHealthCheckStrategy } from "./strategy";

// A real @grpc/grpc-js server implementing the standard grpc.health.v1.Health
// service with the REAL protobuf wire format (HealthCheckRequest{service=1:
// string}, HealthCheckResponse{status=1: enum}), exactly what a Go/Java/Envoy
// health server speaks. The strategy and collector under test are the real ones.

const strategy = new GrpcHealthCheckStrategy();
const collector = new HealthCollector();

const STATUS = { UNKNOWN: 0, SERVING: 1, NOT_SERVING: 2, SERVICE_UNKNOWN: 3 } as const;

function encodeRequest({ service }: { service: string }): Buffer {
  const bytes = Buffer.from(service, "utf8");
  return bytes.length === 0
    ? Buffer.alloc(0)
    : Buffer.concat([Buffer.from([0x0a, bytes.length]), bytes]);
}

function decodeRequest({ data }: { data: Buffer }): { service: string } {
  if (data.length === 0) return { service: "" };
  expect(data[0]).toBe(0x0a);
  const length = data[1] ?? 0;
  return { service: data.subarray(2, 2 + length).toString("utf8") };
}

function encodeResponse({ status }: { status: number }): Buffer {
  return status === 0 ? Buffer.alloc(0) : Buffer.from([0x08, status]);
}

function decodeResponse({ data }: { data: Buffer }): { status: number } {
  return data.length === 0 ? { status: 0 } : { status: data[1] ?? 0 };
}

const serviceStatus: Record<string, number> = {
  "": STATUS.SERVING,
  "it.Serving": STATUS.SERVING,
  "it.Down": STATUS.NOT_SERVING,
};

async function startHealthServer(): Promise<{ server: grpc.Server; port: number }> {
  const server = new grpc.Server();
  server.addService(
    {
      Check: {
        path: "/grpc.health.v1.Health/Check",
        requestStream: false,
        responseStream: false,
        requestSerialize: (message: { service: string }) => encodeRequest(message),
        requestDeserialize: (data: Buffer) => decodeRequest({ data }),
        responseSerialize: (message: { status: number }) => encodeResponse(message),
        responseDeserialize: (data: Buffer) => decodeResponse({ data }),
      },
    },
    {
      Check: (call: grpc.ServerUnaryCall<{ service: string }, { status: number }>, callback: grpc.sendUnaryData<{ status: number }>) => {
        const status = serviceStatus[call.request.service];
        if (status === undefined) {
          // The spec: an unknown service is answered with gRPC status NOT_FOUND.
          callback({ code: grpc.status.NOT_FOUND, details: "unknown service" });
          return;
        }
        callback(null, { status });
      },
    },
  );
  const port = await freePort();
  await new Promise<void>((resolve, reject) => {
    server.bindAsync(`127.0.0.1:${port}`, grpc.ServerCredentials.createInsecure(), (error) =>
      error ? reject(error) : resolve(),
    );
  });
  return { server, port };
}

function probe({
  port,
  service = "",
  rules,
  timeout = 5000,
}: {
  port: number;
  service?: string;
  rules?: unknown;
  timeout?: number;
}) {
  return runProbe({
    strategy,
    strategyConfig: { host: "127.0.0.1", port, timeout },
    collector,
    collectorConfig: { service },
    rules,
  });
}

describeItInProcess("gRPC strategy + health collector (real grpc-js server)", () => {
  let running: { server: grpc.Server; port: number };

  beforeAll(async () => {
    running = await startHealthServer();
  });

  afterAll(() => {
    running.server.forceShutdown();
  });

  it("SERVING for the overall server health", async () => {
    const outcome = await probe({
      port: running.port,
      rules: [{ field: "status", operator: "equals", value: "SERVING" }],
    });
    expect(outcome.transportFailure).toBeUndefined();
    expect(outcome.result?.status).toBe("SERVING");
    expect(outcome.result?.serving).toBe(true);
    expect(outcome.verdict).toBe("healthy");
  });

  it("SERVING for a named service", async () => {
    const outcome = await probe({ port: running.port, service: "it.Serving" });
    expect(outcome.transportFailure).toBeUndefined();
    expect(outcome.result?.status).toBe("SERVING");
  });

  it("NOT_SERVING is a completed RPC exposing status and serving=false, not an error", async () => {
    const outcome = await probe({
      port: running.port,
      service: "it.Down",
      rules: [{ field: "status", operator: "equals", value: "NOT_SERVING" }],
    });
    expect(outcome.transportFailure).toBeUndefined();
    expect(outcome.result?.status).toBe("NOT_SERVING");
    expect(outcome.result?.serving).toBe(false);
    expect(outcome.verdict).toBe("healthy");
  });

  it("NOT_SERVING fails a 'serving is true' assertion, not the collector", async () => {
    const outcome = await probe({
      port: running.port,
      service: "it.Down",
      rules: [{ field: "serving", operator: "equals", value: true }],
    });
    expect(outcome.transportFailure).toBeUndefined();
    expect(outcome.verdict).not.toBe("healthy");
  });

  it("an unknown service (gRPC NOT_FOUND) is a completed RPC reported as SERVICE_UNKNOWN", async () => {
    const outcome = await probe({ port: running.port, service: "it.Nope" });
    expect(outcome.transportFailure).toBeUndefined();
    expect(outcome.result?.status).toBe("SERVICE_UNKNOWN");
    expect(outcome.result?.serving).toBe(false);
  });

  it("an unreachable server is a transport failure", async () => {
    const outcome = await probe({ port: await freePort(), timeout: 1500 });
    expect(outcome.transportFailure).toBeTruthy();
    expect(outcome.verdict).toBe("unhealthy");
  });
});
