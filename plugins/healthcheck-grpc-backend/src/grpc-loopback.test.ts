import { describe, expect, it } from "bun:test";
import * as grpc from "@grpc/grpc-js";
import { defaultGrpcClient } from "./strategy";

/** A health service that answers SERVING (`HealthCheckResponse{status: 1}`). */
async function startServer({ bind }: { bind: string }) {
  const server = new grpc.Server();
  const bytes = (value: Buffer) => value;
  server.addService(
    {
      check: {
        path: "/grpc.health.v1.Health/Check",
        requestStream: false,
        responseStream: false,
        requestSerialize: bytes,
        requestDeserialize: bytes,
        responseSerialize: bytes,
        responseDeserialize: bytes,
      },
    },
    {
      check: (_call: unknown, callback: grpc.sendUnaryData<Buffer>) =>
        callback(null, Buffer.from([0x08, 0x01])),
    },
  );
  const port = await new Promise<number>((resolve, reject) => {
    server.bindAsync(bind, grpc.ServerCredentials.createInsecure(), (error, value) =>
      error ? reject(error) : resolve(value),
    );
  });
  return { port, stop: () => server.forceShutdown() };
}

describe("gRPC client over the checked address", () => {
  it.each([
    ["a host name", "127.0.0.1:0", "localhost"],
    ["an IPv6 address", "[::1]:0", "::1"],
  ])("reaches a server by %s", async (_label, bind, host) => {
    const server = await startServer({ bind });
    try {
      await expect(
        defaultGrpcClient.check({
          host,
          port: server.port,
          service: "",
          useTls: false,
          timeout: 3000,
        }),
      ).resolves.toEqual({ status: "SERVING" });
    } finally {
      server.stop();
    }
  });
});
