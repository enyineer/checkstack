import { describe, expect, it } from "bun:test";
import { networkInterfaces } from "node:os";
import { listenForSelfCallsOnly } from "./self-calls";

const outsideAddress = Object.values(networkInterfaces())
  .flat()
  .find((i) => i?.family === "IPv4" && !i.internal)?.address;

/** Fails with the error code when nothing listens. */
const get = (url: string) =>
  fetch(url, { headers: { connection: "close" } }).then(
    (response) => response.text(),
    (error: unknown) =>
      error instanceof Error && "code" in error ? error.code : error,
  );

describe("listenForSelfCallsOnly", () => {
  it("lets a request in flight call its own instance, and nobody new in", async () => {
    let port = 0;
    const release = Promise.withResolvers<void>();
    const started = Promise.withResolvers<void>();
    const handler = async (request: Request) => {
      if (!request.url.endsWith("/slow")) return new Response("ok");
      started.resolve();
      await release.promise;
      return new Response(`self: ${await get(`http://localhost:${port}/check`)}`);
    };
    const server = Bun.serve({ port: 0, fetch: handler });
    port = server.port ?? 0;
    const slow = get(`http://localhost:${port}/slow`);
    await started.promise;

    const listener = listenForSelfCallsOnly({
      server,
      listen: (address) => Bun.serve({ ...address, fetch: handler }),
      onError: (error) => {
        throw error;
      },
    });
    expect(listener.pendingRequests()).toBe(1);
    if (outsideAddress !== undefined) {
      expect(await get(`http://${outsideAddress}:${port}/`)).toBe("ECONNREFUSED");
    }
    release.resolve();
    expect(await slow).toBe("self: ok");

    // A queue job that finishes later still gets its answer.
    expect(await get(`http://localhost:${port}/job`)).toBe("ok");
    await listener.close();
    expect(await get(`http://localhost:${port}/`)).toBe("ECONNREFUSED");
  });

  it("goes on with the shutdown when the port cannot be taken over", async () => {
    const errors: unknown[] = [];
    const server = Bun.serve({ port: 0, fetch: () => new Response("ok") });
    const listener = listenForSelfCallsOnly({
      server,
      listen: () => {
        throw new Error("in use");
      },
      onError: (error) => errors.push(error),
    });
    expect(errors).toHaveLength(1);
    expect(listener.pendingRequests()).toBe(0);
    await listener.close();
  });
});
