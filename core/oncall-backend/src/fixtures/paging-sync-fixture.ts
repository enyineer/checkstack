import { z } from "zod";
import { Versioned } from "@checkstack/common";
import type {
  ExternalPageLink,
  PageSyncEvent,
  PageSyncPage,
  PagingSyncInbound,
  PagingSyncProvider,
} from "@checkstack/oncall-backend-api";

/**
 * A tiny paging-sync provider for tests: what a PagerDuty or Opsgenie plugin
 * would contribute, with every call recorded and failures scripted. It lives
 * under `src/fixtures` and is imported by tests only; nothing registers it in a
 * running instance.
 */
export const FIXTURE_PLUGIN_ID = "oncall-fixture-pager";

export interface FixtureSyncCall {
  config: { baseUrl: string };
  page: PageSyncPage;
  event: PageSyncEvent;
  link: ExternalPageLink | null;
  externalServiceId: string | null;
  idempotencyKey: string;
}

const configSchema = z.object({
  baseUrl: z
    .string()
    .max(200)
    .describe("Base URL of the fixture incident system."),
});

export function createFixtureSyncProvider({
  id = "pager",
  inbound = true,
}: { id?: string; inbound?: boolean } = {}) {
  const calls: FixtureSyncCall[] = [];
  const script = {
    /** Upcoming `syncPage` calls that throw (decremented per call). */
    failNext: 0,
    message: "The incident system answered 503",
  };
  const bound: { inbound?: PagingSyncInbound } = {};
  let incidents = 0;

  const provider: PagingSyncProvider<z.infer<typeof configSchema>> = {
    id,
    label: "Fixture pager",
    description: "An in-memory incident system for tests.",
    icon: "Siren",
    config: new Versioned({ version: 1, schema: configSchema }),
    capabilities: { inbound, services: true },
    testConnection: async ({ config }) => ({
      ok: config.baseUrl.startsWith("https://"),
      message: config.baseUrl.startsWith("https://")
        ? "Reachable"
        : "Use https",
    }),
    syncPage: async (args) => {
      calls.push(args);
      if (script.failNext > 0) {
        script.failNext -= 1;
        throw new Error(script.message);
      }
      if (args.link) return args.link;
      incidents += 1;
      return {
        externalId: `INC-${incidents}`,
        url: `https://pager.test/incidents/INC-${incidents}`,
      };
    },
    listServices: async ({ cursor }) =>
      cursor === null
        ? {
            services: [{ id: "svc-1", name: "Checkout API" }],
            nextCursor: "page-2",
          }
        : { services: [{ id: "svc-2", name: "Search" }], nextCursor: null },
    ...(inbound
      ? {
          bindInbound: ({
            inbound: callbacks,
          }: {
            inbound: PagingSyncInbound;
          }) => {
            bound.inbound = callbacks;
          },
        }
      : {}),
  };
  return {
    provider,
    calls,
    script,
    /** The callbacks the host bound to this provider; the webhook handler would call them. */
    get inbound(): PagingSyncInbound {
      if (!bound.inbound)
        throw new Error("The host has not bound the provider yet");
      return bound.inbound;
    },
    eventTypes: () => calls.map((call) => call.event.type),
  };
}
