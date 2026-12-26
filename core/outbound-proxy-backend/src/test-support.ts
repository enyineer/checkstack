import { createHash } from "node:crypto";
import type { CacheManager, CacheProvider } from "@checkstack/cache-api";
import type { MirrorRule } from "@checkstack/outbound-proxy-common";
import type { NetworkConfig } from "./network-config";

/** A mutable network configuration: the "shared settings row" of a test. */
export function createConfigStore(initial: Partial<NetworkConfig> = {}): {
  config: NetworkConfig;
  load: () => Promise<NetworkConfig>;
} {
  const config: NetworkConfig = {
    proxyUrl: undefined,
    noProxy: undefined,
    trustedPem: [],
    rules: [],
    allowDirectFallback: true,
    ...initial,
  };
  return {
    config,
    load: async () => ({ ...config, rules: [...config.rules] }),
  };
}

export function mirrorRule(
  over: Partial<MirrorRule> & Pick<MirrorRule, "match" | "replaceWith">,
): MirrorRule {
  return {
    id: "rule-1",
    name: "Mirror",
    enabled: true,
    credentialsScheme: "basic",
    ...over,
  };
}

export function sha256Of(bytes: Uint8Array | string): string {
  return createHash("sha256").update(bytes).digest("hex");
}

/** Read a whole stream (tests only: real code never buffers). */
export async function readAll(
  stream: ReadableStream<Uint8Array>,
): Promise<Uint8Array> {
  const chunks: Uint8Array[] = [];
  const reader = stream.getReader();
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    if (value) chunks.push(value);
  }
  return Buffer.concat(chunks);
}

/** A deterministic body of `size` bytes. */
export function makeBody(size: number): Uint8Array<ArrayBuffer> {
  const bytes = new Uint8Array(size);
  for (let i = 0; i < size; i += 1) bytes[i] = (i * 31 + 7) % 251;
  return bytes;
}

/** A minimal in-memory CacheManager: ONE instance stands for the shared (distributed) cache. */
export function memoryCacheManager(): CacheManager {
  const store = new Map<string, unknown>();
  const provider: CacheProvider = {
    get: async <T>({ key }: { key: string }) => store.get(key) as T | undefined,
    set: async ({ key, value }) => {
      store.set(key, value);
    },
    delete: async ({ key }) => {
      store.delete(key);
    },
    deleteByPrefix: async ({ prefix }) => {
      let removed = 0;
      for (const key of store.keys()) {
        if (key.startsWith(prefix)) {
          store.delete(key);
          removed += 1;
        }
      }
      return removed;
    },
    has: async ({ key }) => store.has(key),
  };
  return {
    getProvider: () => provider,
    getActivePlugin: () => "memory",
    getPlugins: () => [],
    getPlugin: () => void 0,
    getActiveConfig: () => ({}),
    getConfigView: async () => ({ config: {}, storedSecretFields: [] }),
    setActiveBackend: async () => {},
    shutdown: async () => {},
  } as unknown as CacheManager;
}
