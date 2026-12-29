import { useEffect, useRef } from "react";
import { HEALTH_CHECK_RUN_COMPLETED } from "@checkstack/healthcheck-common";
import { useSubscribeAllSignals } from "@checkstack/signal-frontend";

/** The longest a chart waits for new runs that carry no system. */
const UNNAMED_RUN_WAIT_MS = 2000;

/**
 * Move the end of a range that follows "now" when a run of `systemId` completes.
 *
 * A visitor who is not signed in receives the signal without a payload, so any
 * completed run may be one of this system. Those are collected: every move is a
 * new history read, and a large instance completes runs all the time.
 */
export function useRollingRange({
  systemId,
  enabled,
  onAdvance,
}: {
  systemId: string;
  enabled: boolean;
  onAdvance: (now: Date) => void;
}): void {
  const latest = useRef({ enabled, onAdvance });
  latest.current = { enabled, onAdvance };
  const pending = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);

  useEffect(() => () => clearTimeout(pending.current), []);

  const advance = () => {
    if (latest.current.enabled) latest.current.onAdvance(new Date());
  };

  useSubscribeAllSignals(({ signalId, payload }) => {
    if (signalId !== HEALTH_CHECK_RUN_COMPLETED.id || !enabled) return;
    if (payload === undefined) {
      pending.current ??= setTimeout(() => {
        pending.current = undefined;
        advance();
      }, UNNAMED_RUN_WAIT_MS);
      return;
    }
    const run = HEALTH_CHECK_RUN_COMPLETED.payloadSchema.safeParse(payload);
    if (run.success && run.data.systemId === systemId) advance();
  });
}
