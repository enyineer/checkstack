import { extractErrorMessage } from "@checkstack/common";
/**
 * Shares one SIP endpoint (one local socket, one optional registration) between
 * the calls of the same trunk configuration running on this pod.
 *
 * POD-LOCAL BY DESIGN. The pool holds sockets and timers for calls this pod is
 * currently running. It is never a source of truth: the call outcome is
 * reported through CallEvents (durable) and a pod that dies simply loses the
 * sockets of the calls it was running (the trunk times those calls out). There
 * is no table involved, so there is nothing to register with
 * `declareNonReactiveState`; this comment is the declaration.
 */
import { createSocket } from "node:dgram";
import { lookup } from "node:dns/promises";
import type { SipConfig } from "../config";
import { SipEndpoint } from "./endpoint";
import { SipRegistration } from "./register";

export interface EndpointLease {
  endpoint: SipEndpoint;
  /** Address advertised in SDP/Contact (public address or detected interface). */
  address: string;
  release(): Promise<void>;
}

export interface PoolOptions {
  t1Ms?: number;
  t2Ms?: number;
  debug?: (message: string) => void;
}

interface PoolEntry {
  ready: Promise<{
    endpoint: SipEndpoint;
    address: string;
    registration?: SipRegistration;
    refresh?: ReturnType<typeof setTimeout>;
  }>;
  refs: number;
}

/** The local interface address the OS would use to reach `host`. */
export async function detectLocalAddress({
  host,
  port,
}: {
  host: string;
  port: number;
}): Promise<string> {
  const target = await lookup(host);
  const socket = createSocket(target.family === 6 ? "udp6" : "udp4");
  try {
    return await new Promise<string>((resolve, reject) => {
      socket.once("error", reject);
      socket.connect(port, target.address, () =>
        resolve(socket.address().address),
      );
    });
  } finally {
    socket.close();
  }
}

function poolKey({ config }: { config: SipConfig }): string {
  return [
    config.transport,
    config.host,
    config.port,
    config.localSipPort,
    config.publicAddress ?? "",
    config.username ?? "",
    config.register ? "reg" : "noreg",
  ].join("|");
}

export class EndpointPool {
  private readonly entries = new Map<string, PoolEntry>();
  private readonly closing = new Map<string, Promise<void>>();

  constructor(private readonly options: PoolOptions = {}) {}

  async acquire({ config }: { config: SipConfig }): Promise<EndpointLease> {
    const key = poolKey({ config });
    await this.closing.get(key);
    let entry = this.entries.get(key);
    if (entry === undefined) {
      entry = { ready: this.create({ config, key }), refs: 0 };
      this.entries.set(key, entry);
    }
    entry.refs++;
    const claimed = entry;
    try {
      const resolved = await claimed.ready;
      let released = false;
      return {
        endpoint: resolved.endpoint,
        address: resolved.address,
        release: async () => {
          if (released) return;
          released = true;
          await this.release({ key, entry: claimed });
        },
      };
    } catch (error) {
      claimed.refs--;
      if (claimed.refs <= 0 && this.entries.get(key) === claimed)
        this.entries.delete(key);
      throw error;
    }
  }

  /** Number of live endpoints (tests). */
  get size(): number {
    return this.entries.size;
  }

  private async create({ config, key }: { config: SipConfig; key: string }) {
    const address =
      config.publicAddress ??
      (await detectLocalAddress({ host: config.host, port: config.port }));
    const endpoint = await SipEndpoint.create({
      transport: config.transport,
      host: config.host,
      port: config.port,
      localPort: config.localSipPort,
      advertisedAddress: address,
      t1Ms: this.options.t1Ms,
      t2Ms: this.options.t2Ms,
      debug: this.options.debug,
    });
    endpoint.onClose({
      listener: () => {
        this.entries.delete(key);
      },
    });
    const created: {
      endpoint: SipEndpoint;
      address: string;
      registration?: SipRegistration;
      refresh?: ReturnType<typeof setTimeout>;
    } = {
      endpoint,
      address,
    };
    if (config.register && config.username) {
      const registration = new SipRegistration({
        endpoint,
        domain: config.domain ?? config.host,
        user: config.username,
        credentials:
          config.password === undefined
            ? undefined
            : { username: config.username, password: config.password },
        requestedExpiresSeconds: config.registerExpiresSeconds,
      });
      const result = await registration.register().catch((error: unknown) => ({
        ok: false as const,
        status: 0,
        detail: extractErrorMessage(error),
        expiresSeconds: 0,
      }));
      if (!result.ok) {
        endpoint.close();
        throw new Error(`SIP registration failed: ${result.detail}`);
      }
      created.registration = registration;
      const scheduleRefresh = ({ seconds }: { seconds: number }) => {
        const timer = setTimeout(
          () => {
            registration
              .register()
              .then((next) =>
                scheduleRefresh({
                  seconds: next.ok ? next.expiresSeconds : 30,
                }),
              )
              .catch(() => scheduleRefresh({ seconds: 30 }));
          },
          Math.max(10, seconds * 0.8) * 1000,
        );
        timer.unref();
        created.refresh = timer;
      };
      scheduleRefresh({ seconds: result.expiresSeconds });
    }
    return created;
  }

  private async release({
    key,
    entry,
  }: {
    key: string;
    entry: PoolEntry;
  }): Promise<void> {
    entry.refs--;
    if (entry.refs > 0) return;
    if (this.entries.get(key) === entry) this.entries.delete(key);
    const closing = (async () => {
      const resolved = await entry.ready.catch(() => {});
      if (resolved === undefined) return;
      if (resolved.refresh !== undefined) clearTimeout(resolved.refresh);
      if (resolved.registration !== undefined && !resolved.endpoint.isClosed) {
        await resolved.registration.unregister().catch(() => {});
      }
      resolved.endpoint.close();
    })();
    this.closing.set(key, closing);
    await closing;
    if (this.closing.get(key) === closing) this.closing.delete(key);
  }
}

/** The pod-wide pool used by the provider. */
export const defaultEndpointPool = new EndpointPool();
