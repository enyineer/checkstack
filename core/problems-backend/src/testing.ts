/**
 * Test harness for plugins that contribute to the problems platform (kinds,
 * link types, mute sources): the REAL lifecycle engine, store and outbox
 * dispatcher on a test database, with a clock you control. Use it in an
 * integration test (`*.it.test.ts`) to prove your wiring end to end, e.g.
 * "a problem that opens while my mute covers it sends nothing, and one
 * still-open when the mute ends".
 *
 * ```ts
 * const problemsDb = await withTestDb({ schema: problemsSchema, migrationsFolder: problemsMigrationsFolder });
 * const env = createProblemsTestEnv({ db: problemsDb.db, now });
 * const handle = env.extensionPoint.register(myKind, { notify: async ({ message }) => sent.push(message) });
 * await handle.report({ ... });
 * await env.drain();
 * ```
 */
import { fileURLToPath } from "node:url";
import path from "node:path";
import type { SafeDatabase } from "@checkstack/backend-api";
import { EMPTY_READ_SCOPE } from "@checkstack/common";
import type * as schema from "./schema";
import { createProblemsRegistry } from "./registry";
import { createProblemsService } from "./service";
import { createProblemStore } from "./store";
import { createOutboxStore, dispatchOutbox } from "./outbox";
import type { ProblemsExtensionPoint } from "./extension-point";

/** The problems tables, for `withTestDb({ schema })`. */
export * as problemsSchema from "./schema";
/** The problems migrations, for `withTestDb({ migrationsFolder })`. */
export const problemsMigrationsFolder = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  "..",
  "drizzle",
);

/** What one contributing plugin sees (without the catalog-only system deletions). */
export type ProblemsTestExtensionPoint = Omit<ProblemsExtensionPoint, "provideSystemDeletions">;

export function createProblemsTestEnv({
  db,
  now,
}: {
  db: SafeDatabase<typeof schema>;
  /** The clock: move `now.value` and call `advance` to fire close timers. */
  now: { value: Date };
}) {
  const registry = createProblemsRegistry();
  const service = createProblemsService({ registry });
  const store = createProblemStore({ db });
  const outbox = createOutboxStore({ db });
  service.attachRuntime({
    store,
    // Reads are not what this harness is for: callers see nothing.
    auth: { resolveReadScope: async () => EMPTY_READ_SCOPE },
    now: () => now.value,
    logger: { warn: () => {}, debug: () => {} },
    scheduleTimer: async () => {},
    scheduleDispatch: async () => {},
  });

  /** The extension point as a plugin with id `pluginId` gets it. */
  const extensionPointFor = ({ pluginId }: { pluginId: string }): ProblemsTestExtensionPoint => ({
    register: (kind, registration = {}) => {
      registry.addKind({ kind, registration, pluginId });
      return service.kindHandle(kind, registration);
    },
    registerLinkType: (linkType, registration = {}) => {
      registry.addLinkType({ linkType, registration, pluginId });
      return service.linkHandle(linkType, registration);
    },
    registerMuteSource: (source) =>
      service.muteHandle({ muteKind: registry.addMuteSource({ source, pluginId }) }),
  });

  /** Send every due outbox row (kind `notify` and link hooks), as the dispatcher job does. */
  const drain = () =>
    dispatchOutbox({
      db,
      outbox,
      registry,
      now: () => now.value,
      defaultFollowers: async () => [],
      logger: { warn: () => {} },
    });

  /** Move the clock, close every problem whose timer is due, then drain. */
  const advance = async (ms: number) => {
    now.value = new Date(now.value.getTime() + ms);
    for (const problemId of await store.dueProblemIds({ now: now.value, limit: 500 })) {
      await store.fireTimer({ problemId, now: now.value });
    }
    await drain();
  };

  /** The minutely sweep's mute pass, then drain. */
  const sweepMutes = async () => {
    await service.reconcileMutes({ limit: 500 });
    await drain();
  };

  return { extensionPointFor, drain, advance, sweepMutes };
}

/**
 * The pure lifecycle engine, for unit tests that simulate a kind's message
 * sequence without a database (e.g. "a flapping check sends N messages").
 */
export {
  applyReport,
  applyTimer,
  type LifecycleDecision,
  type ProblemRecord,
} from "./lifecycle";
