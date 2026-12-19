import type { QueueCapabilitiesDto } from "@checkstack/queue-common";

/** The warning the queue settings show for a backend, or `undefined` for none. */
export interface QueueBackendWarning {
  title: string;
  description: string;
}

/**
 * What the settings page warns about for the selected queue backend. It reads
 * the backend's DECLARED capabilities and never its id, so a third-party
 * in-process backend gets the warning and a third-party distributed one never
 * does, whatever either is called.
 */
export function queueBackendWarning({
  capabilities,
}: {
  capabilities: QueueCapabilitiesDto | undefined;
}): QueueBackendWarning | undefined {
  if (!capabilities || capabilities.distributed) return undefined;
  const lost = capabilities.persistent
    ? "Pending jobs survive a restart, but each instance still has its own queue."
    : "Jobs will be lost on restart.";
  return {
    title: "Single-instance queue",
    description:
      "This queue keeps its jobs inside one instance. It is suitable for development " +
      `and single-instance deployments only: it will not scale across multiple instances. ${lost} ` +
      "For production environments with multiple instances, select a distributed backend.",
  };
}
