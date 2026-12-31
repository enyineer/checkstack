import { describe } from "bun:test";
import { IT_SERVICE_NAMES, type ItServiceName } from "./services";

type Env = Readonly<Record<string, string | undefined>>;

function truthy(value: string | undefined): boolean {
  return value !== undefined && value !== "" && value !== "0" && value !== "false";
}

/** `CHECKSTACK_IT`: the general integration lane (real Postgres / Redis). */
export function isItEnabled({ env = process.env }: { env?: Env } = {}): boolean {
  return truthy(env.CHECKSTACK_IT);
}

/**
 * `CHECKSTACK_IT` + `CHECKSTACK_IT_PROTOCOLS`: the real-protocol lane, which
 * needs `docker-compose-it.yml` up. Without the second flag the plain
 * `integration` CI job (which has no such services) skips these suites.
 */
export function isProtocolItEnabled({ env = process.env }: { env?: Env } = {}): boolean {
  return isItEnabled({ env }) && truthy(env.CHECKSTACK_IT_PROTOCOLS);
}

/**
 * Is one compose service enabled? Needs the protocol lane, and the service must
 * not be listed in `CHECKSTACK_IT_SKIP_SERVICES` (comma separated, e.g. to run
 * the lane on a machine too small for keycloak and jenkins).
 */
export function isItServiceEnabled({
  service,
  env = process.env,
}: {
  service: ItServiceName;
  env?: Env;
}): boolean {
  if (!isProtocolItEnabled({ env })) return false;
  const skipped = (env.CHECKSTACK_IT_SKIP_SERVICES ?? "")
    .split(",")
    .map((entry) => entry.trim())
    .filter(Boolean);
  const known: readonly string[] = IT_SERVICE_NAMES;
  const unknown = skipped.filter((entry) => !known.includes(entry));
  if (unknown.length > 0) {
    throw new Error(`CHECKSTACK_IT_SKIP_SERVICES names unknown services: ${unknown.join(", ")}`);
  }
  return !skipped.includes(service);
}

/**
 * `describe` that runs only under `CHECKSTACK_IT=1`. For suites that need no
 * compose service (in-process servers) but belong to the integration lane.
 *
 * @public Declares a suite that runs only in the integration lane.
 */
export function describeIt(name: string, fn: () => void): void {
  describe.skipIf(!isItEnabled())(name, fn);
}

/**
 * `describe` that runs only when the real-protocol lane is on AND `service` is
 * enabled. Use one per service so a suite touching mysql is skipped if mysql
 * is excluded:
 *
 * ```ts
 * describeItService("mysql", "mysql strategy", () => {
 *   it("connects", async () => {});
 * });
 * ```
 */
export function describeItService(service: ItServiceName, name: string, fn: () => void): void {
  describe.skipIf(!isItServiceEnabled({ service }))(`[${service}] ${name}`, fn);
}

/**
 * `describe` for a protocol suite that runs its own server in-process (HTTP,
 * TCP, TLS, gRPC, RCON, webhook or vendor API stubs) and needs no compose
 * service. Runs only when `CHECKSTACK_IT=1` and `CHECKSTACK_IT_PROTOCOLS=1`,
 * so it belongs to the protocol lane (`bun run test:it:protocols`).
 */
export function describeItInProcess(name: string, fn: () => void): void {
  describe.skipIf(!isProtocolItEnabled())(`[in-process] ${name}`, fn);
}

/**
 * `describe` for a suite that needs a HEAVY compose service which is not part
 * of the default stack (a compose profile), such as the k3s cluster for the
 * Kubernetes health check. Runs only in the protocol lane AND when the named
 * env flag is truthy, so `bun run test:it:protocols` stays green on a machine
 * or CI job that did not start the service.
 *
 * ```ts
 * describeItOptIn({
 *   flag: "CHECKSTACK_IT_KUBERNETES",
 *   name: "k3s",
 *   fn: () => {
 *     it("lists pods", async () => {});
 *   },
 * });
 * ```
 */
export function describeItOptIn({
  flag,
  name,
  fn,
}: {
  flag: string;
  name: string;
  fn: () => void;
}): void {
  describe.skipIf(!isProtocolItEnabled() || !truthy(process.env[flag]))(
    `[opt-in ${flag}] ${name}`,
    fn,
  );
}
