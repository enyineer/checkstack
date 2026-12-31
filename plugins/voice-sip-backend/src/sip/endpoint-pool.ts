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
import { z } from "zod";
import type { SipConfig } from "../config";
import { SipEndpoint, SipTimeoutError } from "./endpoint";
import {
  SipSignInRefusedError,
  SipUnavailableError,
  SipUnreachableError,
} from "./errors";
import {
  refreshDelayMs,
  SipRegistration,
  type RegistrationResult,
} from "./register";
import { systemDns, type SipCandidate, type SipDns } from "./resolve";

export interface EndpointLease {
  endpoint: SipEndpoint;
  /** Address advertised in SDP/Contact (public address or detected interface). */
  address: string;
  /** Nothing was heard on this endpoint: do not prefer it for later calls. */
  markSilent(): void;
  release(): Promise<void>;
}

export interface PoolOptions {
  t1Ms?: number;
  t2Ms?: number;
  debug?: (message: string) => void;
  /** DNS used to find the provider (tests). */
  dns?: SipDns;
}

interface PoolEntry {
  ready: Promise<{
    endpoint: SipEndpoint;
    address: string;
    registration?: SipRegistration;
    refresh?: ReturnType<typeof setTimeout>;
  }>;
  refs: number;
  /** The config this endpoint serves, whichever address it uses. */
  base: string;
  candidate: SipCandidate;
  silent: boolean;
}

/** The local interface address the OS would use to reach a server. */
export async function detectLocalAddress({
  address,
  family,
  port,
}: SipCandidate): Promise<string> {
  const socket = createSocket(family === 6 ? "udp6" : "udp4");
  try {
    return await new Promise<string>((resolve, reject) => {
      const fail = (error: Error) =>
        reject(new SipUnreachableError(extractErrorMessage(error)));
      socket.once("error", fail);
      socket.connect(port, address, () => resolve(socket.address().address));
    });
  } finally {
    socket.close();
  }
}

const portInUseSchema = z.object({
  cause: z.object({ code: z.literal("EADDRINUSE") }),
});

export function isPortInUse({ error }: { error: unknown }): boolean {
  return portInUseSchema.safeParse(error).success;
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

  get t1Ms(): number {
    return this.options.t1Ms ?? 500;
  }

  get dns(): SipDns {
    return this.options.dns ?? systemDns;
  }

  debug(message: string): void {
    this.options.debug?.(message);
  }

  /** The address an endpoint of this config already uses goes first. */
  preferLive({
    config,
    candidates,
  }: {
    config: SipConfig;
    candidates: SipCandidate[];
  }): SipCandidate[] {
    const base = poolKey({ config });
    const live = [...this.entries.values()].filter(
      (entry) => entry.base === base && !entry.silent,
    );
    const inUse = (candidate: SipCandidate) =>
      live.some(
        (entry) =>
          entry.candidate.address === candidate.address &&
          entry.candidate.port === candidate.port,
      );
    return candidates.toSorted((a, b) => Number(inUse(b)) - Number(inUse(a)));
  }

  /**
   * `limitMs` bounds the TCP connect and the wait for the first answer to the
   * sign-in. Throws `SipUnreachableError` when the address does not answer, and
   * `SipUnavailableError` when it answers the sign-in with 503.
   */
  async acquire({
    config,
    candidate,
    limitMs,
  }: {
    config: SipConfig;
    candidate: SipCandidate;
    limitMs: number;
  }): Promise<EndpointLease> {
    const base = poolKey({ config });
    const key = `${base}|${candidate.address}|${candidate.port}`;
    await this.closing.get(key);
    let entry = this.entries.get(key);
    if (entry === undefined) {
      entry = {
        ready: this.create({ config, candidate, limitMs, key }),
        refs: 0,
        base,
        candidate,
        silent: false,
      };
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
        markSilent: () => {
          claimed.silent = true;
        },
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

  private async openEndpoint({
    config,
    candidate,
    limitMs,
    advertisedAddress,
  }: {
    config: SipConfig;
    candidate: SipCandidate;
    limitMs: number;
    advertisedAddress: string;
  }): Promise<SipEndpoint> {
    const giveUpAt = Date.now() + limitMs;
    for (;;) {
      try {
        return await SipEndpoint.create({
          transport: config.transport,
          address: candidate.address,
          family: candidate.family,
          port: candidate.port,
          connectTimeoutMs: limitMs,
          localPort: config.localSipPort,
          advertisedAddress,
          t1Ms: this.options.t1Ms,
          t2Ms: this.options.t2Ms,
          debug: this.options.debug,
        });
      } catch (error) {
        // A fixed local port may still be held by the endpoint another call
        // is just giving up on for a different address.
        if (!isPortInUse({ error }) || Date.now() >= giveUpAt) throw error;
        await new Promise((resolve) => setTimeout(resolve, 100));
      }
    }
  }

  private async create({
    config,
    candidate,
    limitMs,
    key,
  }: {
    config: SipConfig;
    candidate: SipCandidate;
    limitMs: number;
    key: string;
  }) {
    const address =
      config.publicAddress ?? (await detectLocalAddress(candidate));
    const endpoint = await this.openEndpoint({
      config,
      candidate,
      limitMs,
      advertisedAddress: address,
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
      let result: RegistrationResult;
      try {
        result = await registration.register({ timeoutMs: limitMs });
      } catch (error) {
        endpoint.close();
        throw new SipUnreachableError(
          error instanceof SipTimeoutError
            ? error.message
            : `Cannot send the sign-in: ${extractErrorMessage(error)}`,
        );
      }
      if (!result.ok) {
        endpoint.close();
        if (result.status === 503) throw new SipUnavailableError(result.detail);
        throw new SipSignInRefusedError(result.detail, result.status);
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
          refreshDelayMs({ seconds }),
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
