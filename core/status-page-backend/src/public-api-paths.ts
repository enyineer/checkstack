import { statusPageContract } from "@checkstack/status-page-common";

/**
 * Every procedure a visitor of a custom-domain host may call: ALL procedures of
 * the status-page contract with `userType: "public"`.
 *
 * A verified custom domain serves only the public page: the host-routing
 * middleware answers 404 to any `/api` path not in this list. The list used to
 * be written by hand, and a forgotten procedure broke ON CUSTOM DOMAINS ONLY,
 * silently ("Subscribe" did, while the in-app `/statuspage/view/<slug>` route
 * kept working). It is derived now: declaring a procedure public is the one
 * decision, and it already means that anyone on the internet can call it on the
 * main address. Every other procedure stays blocked here, whatever its rules.
 */
export const PUBLIC_HOST_PROCEDURES: readonly string[] = Object.entries(
  statusPageContract,
)
  .filter(([, procedure]) => procedure["~orpc"].meta.userType === "public")
  .map(([name]) => name);

/**
 * The allow-listed `/api` paths for a public host, in the platform's
 * `/api/<pluginId>/<procedure>` shape.
 */
export function buildPublicHostApiPaths({
  pluginId,
}: {
  pluginId: string;
}): string[] {
  return PUBLIC_HOST_PROCEDURES.map((name) => `/api/${pluginId}/${name}`);
}
