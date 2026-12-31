import {
  type ReadinessCheck,
  type ReadinessCheckResult,
  type ReadinessRegistry,
} from "@checkstack/backend-api/host";
import type { PluginReadinessCheck } from "@checkstack/backend-api";
import { createOwnedRegistry } from "@checkstack/backend-api";
import { extractErrorMessage, resolveOptionalText } from "@checkstack/common";
import { rootLogger } from "../logger";

/**
 * Snapshot returned to /ready callers.
 */
export interface ReadinessSnapshot {
  ready: boolean;
  checks: Array<{
    name: string;
    /** The probe's resolved label, when it declares one. */
    label?: string;
    critical: boolean;
    ok: boolean;
    message?: string;
    /** Set when the probe threw (treated as ok=false for critical checks). */
    error?: string;
    /** Wall-clock duration for the probe (milliseconds). */
    durationMs: number;
  }>;
}

/**
 * Core implementation backing both `hostServices.readinessRegistry`
 * and the `/.checkstack/ready` endpoint (server-facing). Plugins call `register`; the server
 * calls `evaluate()`.
 */
export class CoreReadinessRegistry {
  /**
   * Probes are owner-tracked: a duplicate probe name throws naming both
   * plugins (it used to overwrite with a warning), and an uninstalled plugin's
   * probes leave `/.checkstack/ready`.
   */
  // Probe names are operator-facing and unqualified ("core.init", "database"),
  // so ids are taken as given.
  private readonly checks = createOwnedRegistry<ReadinessCheck>({
    name: "core.readiness",
    idMode: "global", notNamespaced: "a probe name is shown to operators and never stored",
    idOf: (check) => check.name,
  });

  register({
    check,
    owner,
  }: {
    check: ReadinessCheck;
    /** The contributing plugin (or `core` for the host's own probes). */
    owner: { pluginId: string };
  }): void {
    this.checks.register({ owner, definition: check });
    rootLogger.debug(
      `   -> Registered readiness probe '${check.name}' (critical=${check.critical ?? true})`,
    );
  }

  /**
   * Run every probe in parallel. Critical failures set `ready = false`.
   * Throws are caught and reported as `ok: false`.
   */
  async evaluate(): Promise<ReadinessSnapshot> {
    const results = await Promise.all(
      this.checks.list().map(async (c) => {
        const start = performance.now();
        const critical = c.critical ?? true;
        try {
          const r: ReadinessCheckResult = await c.check();
          return {
            name: c.name,
            label: resolveOptionalText(c.label),
            critical,
            ok: r.ok,
            message: r.message,
            durationMs: Math.round(performance.now() - start),
          };
        } catch (error) {
          return {
            name: c.name,
            label: resolveOptionalText(c.label),
            critical,
            ok: false,
            error: extractErrorMessage(error, String(error)),
            durationMs: Math.round(performance.now() - start),
          };
        }
      }),
    );

    const ready = results.every((r) => r.ok || !r.critical);
    return { ready, checks: results };
  }

  /**
   * Returns true while no probes are registered. Used to give a stable answer
   * before plugins have had a chance to register their checks.
   */
  isEmpty(): boolean {
    return this.checks.size === 0;
  }
}

/**
 * Plugin-facing scoped view (currently identical to the underlying registry —
 * we intentionally don't namespace probe names by plugin so operators can read
 * them at a glance, but plugins are encouraged to prefix their own names).
 */
export function createScopedReadinessRegistry({
  global,
  owner,
}: {
  global: CoreReadinessRegistry;
  owner: { pluginId: string };
}): ReadinessRegistry {
  return {
    register(check: ReadinessCheck) {
      global.register({ check, owner });
    },
  };
}

/** The time a plugin readiness probe gets; then its signal aborts and it fails. */
export const PLUGIN_READINESS_TIMEOUT_MS = 5000;

/**
 * Register a plugin's readiness probe (`env.registerReadinessCheck`): the probe
 * is named `<pluginId>.<name>`, owned by the plugin (so an uninstall removes
 * it), and fails when it takes longer than {@link PLUGIN_READINESS_TIMEOUT_MS}.
 */
export function registerPluginReadinessCheck({
  registry,
  pluginId,
  check,
  timeoutMs = PLUGIN_READINESS_TIMEOUT_MS,
}: {
  registry: CoreReadinessRegistry;
  pluginId: string;
  check: PluginReadinessCheck;
  /** Tests only. */
  timeoutMs?: number;
}): void {
  registry.register({
    owner: { pluginId },
    check: {
      name: `${pluginId}.${check.name}`,
      label: check.label,
      critical: check.critical,
      check: async () => {
        const controller = new AbortController();
        let timer: ReturnType<typeof setTimeout> | undefined;
        // A probe that ignores the signal must not hang the whole endpoint, so
        // the answer is decided here when the time is up.
        const timedOut = new Promise<ReadinessCheckResult>((resolve) => {
          timer = setTimeout(() => {
            controller.abort();
            resolve({ ok: false, message: `timed out after ${timeoutMs / 1000} s` });
          }, timeoutMs);
        });
        try {
          return await Promise.race([
            check.check({ signal: controller.signal }),
            timedOut,
          ]);
        } finally {
          clearTimeout(timer);
        }
      },
    },
  });
}
