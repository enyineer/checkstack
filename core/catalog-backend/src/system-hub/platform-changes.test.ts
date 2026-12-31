import { describe, expect, it } from "bun:test";
import { automationHooks } from "@checkstack/automation-backend-api";
import { gitopsHooks } from "@checkstack/gitops-backend-api";
import { statusPageHooks } from "@checkstack/status-page-backend-api";
import { SYSTEM_SITUATION_CHANGED } from "@checkstack/catalog-common";
import type { Hook } from "@checkstack/common";
import { subscribeSystemHubChangeHooks } from "./change-hooks";
import { createPlatformChangeContributors } from "./platform-changes";

/** Subscribe the platform contributors and return what each hook emits. */
function wire() {
  const listeners = new Map<string, (payload: unknown) => Promise<void>>();
  const broadcasts: Array<{ systemId: string; sourceId?: string }> = [];
  subscribeSystemHubChangeHooks({
    contributors: createPlatformChangeContributors(),
    onHook: (({
      hook,
      listener,
    }: {
      hook: { id: string };
      listener: unknown;
    }) => {
      listeners.set(hook.id, listener as (payload: unknown) => Promise<void>);
      return { unsubscribe: async () => {} } as never;
    }) as never,
    signalService: {
      broadcast: async ({ signal, payload }) => {
        if (signal.id === SYSTEM_SITUATION_CHANGED.id) {
          broadcasts.push(payload as { systemId: string; sourceId?: string });
        }
      },
    },
    logger: { warn: () => {} },
  });
  return { listeners, broadcasts };
}

describe("platform situation change feeds", () => {
  it("subscribes to the status page, automation and GitOps hooks", () => {
    const { listeners } = wire();
    expect([...listeners.keys()].toSorted()).toEqual(
      [
        automationHooks.runChanged.id,
        gitopsHooks.syncEventRecorded.id,
        statusPageHooks.systemReferencesChanged.id,
      ].toSorted(),
    );
  });

  it("a status page write refreshes every system it shows", async () => {
    const { listeners, broadcasts } = wire();
    await listeners.get(statusPageHooks.systemReferencesChanged.id)?.({
      pageId: "p1",
      systemIds: ["a", "b"],
    });
    expect(broadcasts).toEqual([
      { systemId: "a", sourceId: "status-page" },
      { systemId: "b", sourceId: "status-page" },
    ]);
  });

  it("an automation run refreshes the system named by its context key", async () => {
    const { listeners, broadcasts } = wire();
    await listeners.get(automationHooks.runChanged.id)?.({
      runId: "r1",
      contextKey: "sys-1",
    });
    expect(broadcasts).toEqual([{ systemId: "sys-1", sourceId: "automation" }]);
  });

  it("a run started by an incident refreshes every system of the incident", async () => {
    const { listeners, broadcasts } = wire();
    await listeners.get(automationHooks.runChanged.id)?.({
      runId: "r1",
      contextKey: "incident-1",
      systemIds: ["sys-1", "sys-2"],
    });
    expect(broadcasts).toEqual([
      { systemId: "sys-1", sourceId: "automation" },
      { systemId: "sys-2", sourceId: "automation" },
    ]);
  });

  it("a GitOps sync event refreshes a System entity only", async () => {
    const { listeners, broadcasts } = wire();
    const listener = listeners.get(gitopsHooks.syncEventRecorded.id);
    await listener?.({ kind: "System", entityId: "sys-1" });
    await listener?.({ kind: "Group", entityId: "grp-1" });
    expect(broadcasts).toEqual([{ systemId: "sys-1", sourceId: "gitops" }]);
  });
});
