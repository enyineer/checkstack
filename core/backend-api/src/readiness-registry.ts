import type { Text } from "@checkstack/common";

/**
 * Result of a single readiness probe.
 */
export interface ReadinessCheckResult {
  ok: boolean;
  /** Optional human-readable detail (shown verbatim in the /ready response). */
  message?: string;
}

/**
 * Single readiness check. The platform calls these in parallel from `/.checkstack/ready`.
 *
 * Implementations should return quickly (target < 1s). Long-running probes
 * should cache their last result and refresh in the background — the
 * `/.checkstack/ready` endpoint is hit by orchestrators (k8s, docker-compose) on a tight
 * loop and slow probes will produce false-negative restarts.
 */
export interface ReadinessCheck {
  /** Probe id (e.g. "database", "queue", "auth-strategy-loaded"). Stable. */
  name: string;
  /** Sentence-case description of what the probe checks, shown next to it. */
  label: Text;
  /** True if this probe should block startup. False = informational only. */
  critical?: boolean;
  check: () => Promise<ReadinessCheckResult>;
}

/**
 * The host's registry behind the `/.checkstack/ready` endpoint (`hostServices.readinessRegistry`).
 *
 * The core platform always contributes a "core.init" probe that flips ready
 * once `init()` has resolved. A plugin adds its own through
 * `env.registerReadinessCheck(...)`, which namespaces the probe as
 * `<pluginId>.<name>`, gives it an abort signal and removes it again when the
 * plugin is uninstalled.
 *
 * @example
 * ```ts
 * env.registerReadinessCheck({
 *   name: "database",
 *   label: "Database",
 *   critical: true,
 *   check: async () => {
 *     const reachable = await db.execute(sql`SELECT 1`).then(() => true, () => false);
 *     return { ok: reachable, message: reachable ? undefined : "database not reachable" };
 *   },
 * });
 * ```
 */
export interface ReadinessRegistry {
  register(check: ReadinessCheck): void;
}
