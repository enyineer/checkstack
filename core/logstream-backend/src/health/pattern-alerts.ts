/**
 * Lookups of the health checks that alert on one log pattern.
 *
 * Two readers over the SAME match rule (`findPatternAlerts` in
 * `logstream-common`), differing only in WHO reads the configurations:
 *
 * - {@link createCallerPatternAlertFinder} reads as the CALLER (their cookie or
 *   bearer is forwarded), so it returns only checks the caller may open. It
 *   backs `logstream.listPatternAlerts`, the dialog's "this pattern already has
 *   an alert" link.
 * - {@link createPatternAlertCounter} reads with the trusted platform client, so
 *   it sees EVERY alert. It backs the duplicate guard, which must refuse a
 *   second alert even when the first belongs to a team the caller cannot read;
 *   it only ever answers "is there another one", never names it.
 */

import {
  createUserScopedRpcClient,
  forwardableAuthHeadersFrom,
  type RpcClient,
} from "@checkstack/backend-api";
import { HealthCheckApi } from "@checkstack/healthcheck-common";
import {
  findPatternAlerts,
  type PatternAlert,
} from "@checkstack/logstream-common";

/** Existing alerts on a pattern, as the caller may see them. */
export type CallerPatternAlertFinder = (params: {
  streamId: string;
  patternId: string;
  requestHeaders: Headers | undefined;
}) => Promise<PatternAlert[]>;

/** Production finder: re-enters health checks AS the caller. */
export function createCallerPatternAlertFinder({
  internalUrl,
}: {
  internalUrl: string;
}): CallerPatternAlertFinder {
  return async ({ streamId, patternId, requestHeaders }) => {
    const client = createUserScopedRpcClient({
      internalUrl,
      forwardHeaders: forwardableAuthHeadersFrom(requestHeaders),
    }).forPlugin(HealthCheckApi);
    const { configurations } = await client.getConfigurations();
    return findPatternAlerts({ configurations, streamId, patternId }).map(
      (check) => ({ id: check.id, name: check.name }),
    );
  };
}

/** How many alerts watch a pattern, EXCLUDING one check id (an edit of itself). */
export type PatternAlertCounter = (params: {
  streamId: string;
  patternId: string;
  excludeConfigurationId?: string;
}) => Promise<number>;

/** Trusted counter for the duplicate guard. Absent client = no way to know = 0. */
export function createPatternAlertCounter({
  rpcClient,
}: {
  rpcClient: RpcClient | undefined;
}): PatternAlertCounter {
  return async ({ streamId, patternId, excludeConfigurationId }) => {
    if (!rpcClient) return 0;
    const { configurations } = await rpcClient
      .forPlugin(HealthCheckApi)
      .getConfigurations();
    return findPatternAlerts({ configurations, streamId, patternId }).filter(
      (check) => check.id !== excludeConfigurationId,
    ).length;
  };
}
