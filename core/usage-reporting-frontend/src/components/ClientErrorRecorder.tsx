import { useEffect, useRef } from "react";
import {
  subscribeCaughtErrors,
  usePluginClient,
} from "@checkstack/frontend-api";
import {
  levelIncludes,
  UsageReportingApi,
} from "@checkstack/usage-reporting-common";
import { useUsageReportingStatus } from "../hooks";
import {
  ClientErrorBatcher,
  errorOfErrorEvent,
  fingerprintClientError,
} from "../logic/fingerprint";
import { UI_FLUSH_INTERVAL_MS } from "../logic/ui-events";

/**
 * Error fingerprints for opt-in usage reporting (errors level, signed-in
 * visitors only). Listens for uncaught errors and unhandled rejections and
 * reduces each to `{ errorClass, locationHash, pluginId }`: never the message
 * and never the stack. Render errors that the app's React error boundaries
 * contain never reach `window.onerror`, so the boundaries report them on the
 * frontend-api caught-errors bus, which this subscribes to as well.
 */
export function ClientErrorRecorder() {
  const { signedIn, data: status } = useUsageReportingStatus();
  if (
    !signedIn ||
    status === undefined ||
    !levelIncludes({ level: status.level, atLeast: "errors" })
  ) {
    return null;
  }
  return <ActiveClientErrorRecorder />;
}

function ActiveClientErrorRecorder() {
  const client = usePluginClient(UsageReportingApi);
  const record = client.recordClientErrors.useMutation();
  // Telemetry is best effort: a failed batch is dropped, never retried.
  const mutateRef = useRef(record.mutate);
  mutateRef.current = record.mutate;
  const batcherRef = useRef<ClientErrorBatcher | undefined>(undefined);
  if (batcherRef.current === undefined) {
    batcherRef.current = new ClientErrorBatcher();
  }
  const batcher = batcherRef.current;

  useEffect(() => {
    const ownOrigin = globalThis.location.origin;
    const report = (error: unknown): void => {
      void fingerprintClientError({ error, ownOrigin })
        .then((fingerprint) => {
          if (fingerprint !== undefined) batcher.record({ fingerprint });
        })
        .catch(() => {
          // Fingerprinting must never throw into the page.
        });
    };
    const onError = (event: ErrorEvent) => {
      const payload = errorOfErrorEvent({ event });
      if (payload !== undefined) report(payload.error);
    };
    const onRejection = (event: PromiseRejectionEvent) => report(event.reason);
    const unsubscribeCaught = subscribeCaughtErrors(report);
    globalThis.addEventListener("error", onError);
    globalThis.addEventListener("unhandledrejection", onRejection);

    const flush = () => {
      const batch = batcher.drain();
      if (batch === undefined) return;
      mutateRef.current(batch);
    };
    const interval = setInterval(flush, UI_FLUSH_INTERVAL_MS);
    const onVisibility = () => {
      if (document.visibilityState === "hidden") flush();
    };
    document.addEventListener("visibilitychange", onVisibility);
    return () => {
      unsubscribeCaught();
      globalThis.removeEventListener("error", onError);
      globalThis.removeEventListener("unhandledrejection", onRejection);
      clearInterval(interval);
      document.removeEventListener("visibilitychange", onVisibility);
      flush();
    };
  }, [batcher]);

  return null;
}
