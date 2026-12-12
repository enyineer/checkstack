import type { OptionsResolverArgs, OptionsResolverMetadata, RpcApi } from "@checkstack/frontend-api";

import type { OptionsResolver } from "./types";

/**
 * Index the contributed options resolvers by resolver id. The FIRST
 * contribution of an id wins, so an id has exactly one owner.
 */
export function indexContributedResolvers({
  extensions,
}: {
  extensions: ReadonlyArray<{ metadata?: OptionsResolverMetadata }>;
}): Map<string, OptionsResolverMetadata["resolve"]> {
  const out = new Map<string, OptionsResolverMetadata["resolve"]>();
  for (const extension of extensions) {
    const metadata = extension.metadata;
    if (!metadata || out.has(metadata.resolver)) continue;
    out.set(metadata.resolver, metadata.resolve);
  }
  return out;
}

/**
 * Wait for a resolver to appear under `name`. Plugin frontends load as lazy
 * chunks and register reactively, so a field can mount a beat before the
 * owning plugin registered its resolver. Resolves at once when present;
 * throws a clear error if it never arrives within `timeoutMs`. `now` / `sleep`
 * are injectable for tests.
 */
export async function waitForResolver<T>({
  name,
  lookup,
  timeoutMs = 8000,
  pollMs = 60,
  now = () => Date.now(),
  sleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms)),
}: {
  name: string;
  lookup: (name: string) => T | undefined;
  timeoutMs?: number;
  pollMs?: number;
  now?: () => number;
  sleep?: (ms: number) => Promise<void>;
}): Promise<T> {
  const deadline = now() + timeoutMs;
  for (;;) {
    const found = lookup(name);
    if (found) return found;
    if (now() >= deadline) {
      throw new Error(`No options resolver registered for "${name}"`);
    }
    await sleep(pollMs);
  }
}

/**
 * A STABLE `optionsResolvers` object: each name resolves at CALL time, first
 * against the page's explicit resolvers, then against the contributed ones
 * (waiting briefly for a lazy plugin chunk). Reading at call time keeps the
 * object identity stable while still using the latest host values.
 */
export function createOptionsResolverProxy({
  getExplicit,
  getContributed,
  getArgs,
  waitOptions,
}: {
  getExplicit: () => Record<string, OptionsResolver> | undefined;
  getContributed: () => Map<string, OptionsResolverMetadata["resolve"]>;
  getArgs: () => { hostValues: Readonly<Record<string, unknown>>; rpcApi: RpcApi | undefined };
  waitOptions?: { timeoutMs?: number; pollMs?: number; now?: () => number; sleep?: (ms: number) => Promise<void> };
}): Record<string, OptionsResolver> {
  return new Proxy<Record<string, OptionsResolver>>(
    {},
    {
      get: (_target, prop) => {
        if (typeof prop !== "string") return;
        const name = prop;
        const resolver: OptionsResolver = async (formValues) => {
          // A contributed resolver owns its id, so it wins over a page's
          // catch-all resolvers (the automation connection bridge answers any
          // name once a provider is chosen).
          const registered = getContributed().get(name);
          const explicit = registered ? undefined : getExplicit()?.[name];
          if (explicit) return explicit(formValues);
          const contributed = registered ?? await waitForResolver({
            name,
            lookup: (key) => getContributed().get(key),
            ...waitOptions,
          });
          const { hostValues, rpcApi } = getArgs();
          if (!rpcApi) throw new Error("The options list needs the app's API.");
          const args: OptionsResolverArgs = { formValues, hostValues, rpcApi };
          return contributed(args);
        };
        return resolver;
      },
      has: () => true,
    },
  );
}
