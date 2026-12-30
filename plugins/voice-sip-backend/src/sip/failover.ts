/**
 * Tries the addresses of a provider until one answers.
 *
 * Time budget, in multiples of the SIP round-trip estimate T1 (500 ms):
 * - an address with more addresses behind it gets 8 x T1 (4 s) to connect and
 *   to send its first answer;
 * - the last (or only) one gets what is left of 32 x T1 (16 s), at least 4 s
 *   and at most 20 x T1 (10 s).
 * With at most four addresses nobody waits longer than about 16 s, plus DNS.
 * Each address gets its own ring time once it answers.
 *
 * The next address is also tried after `503 Service Unavailable` (RFC 3263
 * 4.3). Any other answer is final.
 */
import { extractErrorMessage } from "@checkstack/common";
import type { SipConfig } from "../config";
import { SipUnavailableError, SipUnreachableError } from "./errors";
import type { EndpointLease, EndpointPool } from "./endpoint-pool";
import { resolveSipCandidates, type SipCandidate } from "./resolve";

export interface Attempt<T> {
  /** Nothing was heard from this address: the next one may be tried. */
  silent: boolean;
  /** Answered 503 before any ringing: the next address may be tried. */
  unavailable?: boolean;
  value: T;
}

export type TrunkResult<T> =
  { ok: true; value: T } | { ok: false; message: string };

const formatAddress = ({ address, port }: SipCandidate) =>
  address.includes(":") ? `[${address}]:${port}` : `${address}:${port}`;

function noAnswerMessage({
  config,
  tried,
}: {
  config: SipConfig;
  tried: SipCandidate[];
}): string {
  const what = config.register ? "did not answer the sign-in" : "did not answer";
  return `The provider at ${config.host} ${what} (tried ${tried.map((candidate) => formatAddress(candidate)).join(", ")}). Check the provider address, port and connection type, and that your firewall lets SIP traffic through.`;
}

/**
 * Connect to the first address that answers and run `attempt` on it. `attempt`
 * owns the lease: it releases it.
 */
export async function connectTrunk<T>({
  config,
  pool,
  signal,
  attempt,
}: {
  config: SipConfig;
  pool: EndpointPool;
  signal?: AbortSignal;
  attempt: (args: {
    lease: EndpointLease;
    limitMs: number;
  }) => Promise<Attempt<T>>;
}): Promise<TrunkResult<T>> {
  let candidates: SipCandidate[];
  try {
    candidates = await resolveSipCandidates({
      host: config.host,
      port: config.port,
      transport: config.transport,
      dns: pool.dns,
    });
  } catch (error) {
    return { ok: false, message: extractErrorMessage(error) };
  }
  candidates = pool.preferLive({ config, candidates });
  const { t1Ms } = pool;
  const deadline = Date.now() + 32 * t1Ms;
  const tried: SipCandidate[] = [];
  // What a 503 said: the result when no later address does better.
  let unavailable: TrunkResult<T> | undefined;
  for (const [index, candidate] of candidates.entries()) {
    if (signal?.aborted) return { ok: false, message: "Call canceled" };
    const share = 8 * t1Ms;
    const limitMs =
      index < candidates.length - 1
        ? share
        : Math.min(20 * t1Ms, Math.max(share, deadline - Date.now()));
    let lease: EndpointLease;
    try {
      lease = await pool.acquire({ config, candidate, limitMs });
    } catch (error) {
      if (error instanceof SipUnavailableError) {
        pool.debug(`${formatAddress(candidate)} is unavailable`);
        unavailable = { ok: false, message: error.message };
        continue;
      }
      if (!(error instanceof SipUnreachableError)) {
        return { ok: false, message: extractErrorMessage(error) };
      }
      pool.debug(
        `No SIP answer from ${formatAddress(candidate)}: ${error.message}`,
      );
      tried.push(candidate);
      continue;
    }
    const result = await attempt({ lease, limitMs });
    if (result.unavailable && index < candidates.length - 1) {
      pool.debug(`${formatAddress(candidate)} is unavailable`);
      unavailable = { ok: true, value: result.value };
      continue;
    }
    if (!result.silent) return { ok: true, value: result.value };
    pool.debug(`No SIP answer from ${formatAddress(candidate)}`);
    tried.push(candidate);
  }
  return (
    unavailable ?? { ok: false, message: noAnswerMessage({ config, tried }) }
  );
}
