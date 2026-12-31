import { hostname } from "node:os";

/** A readable, unique-per-process pod id: the host name (the pod name in Kubernetes) plus a random suffix. */
export function newPodId({
  host = hostname(),
}: { host?: string } = {}): string {
  const safe =
    host
      .toLowerCase()
      .replaceAll(/[^a-z0-9.-]/g, "-")
      .slice(0, 60) || "pod";
  return `${safe}-${crypto.randomUUID().slice(0, 8)}`;
}
