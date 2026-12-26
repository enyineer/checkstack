/**
 * Platform-wide extra trust: a local HTTPS server with a self-signed
 * certificate FAILS through the platform's guarded fetch and the external
 * fetch until the certificate is added in the shared settings, and then passes
 * on a SECOND backend instance that was created before the change, without a
 * restart. Also: removing the certificate stops trusting it, an unrelated
 * certificate does not help, and the system roots stay trusted.
 */
import {
  createExternalFetch,
  installGlobalFetchTrust,
  setOutboundTrustProvider,
} from "@checkstack/backend-api/host";
import { afterEach, describe, expect, it } from "bun:test";
import { createGuardedFetch } from "@checkstack/backend-api";
import {
  createMockLogger,
  selfSignedTls,
} from "@checkstack/test-utils-backend";
import { createConfigStore, memoryCacheManager } from "./test-support";
import { createTrustProvider } from "./trust-provider";

const servers: Array<ReturnType<typeof Bun.serve>> = [];
afterEach(async () => {
  setOutboundTrustProvider(undefined);
  for (const server of servers.splice(0)) await server.stop(true);
});

function httpsServer() {
  const material = selfSignedTls({ hosts: ["localhost", "127.0.0.1"] });
  const server = Bun.serve({
    hostname: "127.0.0.1",
    port: 0,
    tls: { key: material.key, cert: material.cert },
    fetch: () => new Response("secure ok"),
  });
  servers.push(server);
  return { material, url: `https://localhost:${server.port}/` };
}

const logger = createMockLogger();
const allowLoopback = { denyCidrs: [] as string[], logger };

describe("platform-wide trusted certificates", () => {
  it("applies a certificate added on one instance to a second instance without a restart", async () => {
    const { material, url } = httpsServer();
    const store = createConfigStore();
    const sharedCache = memoryCacheManager();
    const instanceA = createTrustProvider({
      loadConfig: store.load,
      cacheManager: sharedCache,
      logger,
    });
    const instanceB = createTrustProvider({
      loadConfig: store.load,
      cacheManager: sharedCache,
      logger,
    });
    // This process plays instance B: its fetches ask B's provider.
    setOutboundTrustProvider(instanceB.provider);
    const guarded = createGuardedFetch(allowLoopback);
    const external = createExternalFetch({ timeoutMs: 5000 });

    await expect(guarded(url)).rejects.toThrow();
    await expect(external(url)).rejects.toThrow();

    // An admin adds the certificate on instance A (saves settings + invalidates).
    store.config.trustedPem = [material.ca];
    await instanceA.invalidate();

    const viaGuarded = await guarded(url);
    expect(await viaGuarded.text()).toBe("secure ok");
    const viaExternal = await external(url);
    expect(await viaExternal.text()).toBe("secure ok");
  });

  it("stops trusting a certificate once it is removed", async () => {
    const { material, url } = httpsServer();
    const store = createConfigStore({ trustedPem: [material.ca] });
    const trust = createTrustProvider({
      loadConfig: store.load,
      cacheManager: memoryCacheManager(),
      logger,
    });
    setOutboundTrustProvider(trust.provider);
    const guarded = createGuardedFetch(allowLoopback);

    expect((await guarded(url)).status).toBe(200);

    store.config.trustedPem = [];
    await trust.invalidate();
    await expect(guarded(url)).rejects.toThrow();
  });

  it("does not trust the server because of an unrelated certificate", async () => {
    const { url } = httpsServer();
    const other = selfSignedTls({ commonName: "Unrelated CA" });
    const store = createConfigStore({ trustedPem: [other.ca] });
    const trust = createTrustProvider({
      loadConfig: store.load,
      cacheManager: memoryCacheManager(),
      logger,
    });
    setOutboundTrustProvider(trust.provider);
    await expect(createGuardedFetch(allowLoopback)(url)).rejects.toThrow();
  });

  it("falls back to the default roots when the provider fails (never more trust)", async () => {
    const { url } = httpsServer();
    setOutboundTrustProvider(async () => {
      throw new Error("settings database down");
    });
    await expect(createGuardedFetch(allowLoopback)(url)).rejects.toThrow();
  });

  it("keeps plain HTTP and the system roots untouched when no extras are configured", async () => {
    const plain = Bun.serve({
      hostname: "127.0.0.1",
      port: 0,
      fetch: () => new Response("plain"),
    });
    servers.push(plain);
    const store = createConfigStore();
    const trust = createTrustProvider({
      loadConfig: store.load,
      cacheManager: memoryCacheManager(),
      logger,
    });
    setOutboundTrustProvider(trust.provider);
    const response = await createGuardedFetch(allowLoopback)(
      `http://127.0.0.1:${plain.port}/`,
    );
    expect(await response.text()).toBe("plain");
  });

  it("makes a bare fetch trust the certificates, per request, and leaves explicit tls and plain HTTP alone", async () => {
    const { material, url } = httpsServer();
    const store = createConfigStore();
    const trust = createTrustProvider({
      loadConfig: store.load,
      cacheManager: memoryCacheManager(),
      logger,
    });
    setOutboundTrustProvider(trust.provider);
    const restore = installGlobalFetchTrust();
    try {
      await expect(fetch(url)).rejects.toThrow();

      store.config.trustedPem = [material.ca];
      await trust.invalidate();
      expect(await (await fetch(url)).text()).toBe("secure ok");

      // An explicit tls option wins (here: a CA that does not match).
      const other = selfSignedTls({ commonName: "Other" });
      await expect(
        fetch(url, { tls: { ca: other.ca } } as RequestInit),
      ).rejects.toThrow();

      // Installing twice does not stack wrappers.
      const second = installGlobalFetchTrust();
      second();
      expect(await (await fetch(url)).text()).toBe("secure ok");

      const plain = Bun.serve({
        hostname: "127.0.0.1",
        port: 0,
        fetch: () => new Response("plain"),
      });
      servers.push(plain);
      expect(
        await (await fetch(`http://127.0.0.1:${plain.port}/`)).text(),
      ).toBe("plain");
    } finally {
      restore();
    }
  });
});
