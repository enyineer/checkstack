import { describe, expect, it } from "bun:test";
import { storyLinkKey } from "@checkstack/problems-common";
import type { PluginClientFactory } from "@checkstack/frontend-api";
import { loadEditableSourceIds, resolveSourceTypeNames, resolveTelemetryStoryLinks } from "./story-links";

const link = (resourceId: string) => ({
  kindId: "source",
  resourceType: "telemetry.source",
  resourceId,
});

describe("resolveTelemetryStoryLinks", () => {
  it("names a readable source and links its editor", () => {
    const out = resolveTelemetryStoryLinks({
      links: [link("src-1")],
      sources: [{ id: "src-1", name: "prod-prometheus" }],
      editableIds: new Set(["src-1"]),
    });
    expect(out[storyLinkKey(link("src-1"))]).toEqual({
      name: "prod-prometheus",
      href: "/settings/telemetry/source/src-1",
    });
  });

  it("hides a source the viewer cannot read", () => {
    const out = resolveTelemetryStoryLinks({ links: [link("secret")], sources: [], editableIds: new Set() });
    expect(out[storyLinkKey(link("secret"))]).toBeNull();
  });
});

describe("loadEditableSourceIds and the link gate", () => {
  const authClient = ({ rules, accessible }: { rules: string[]; accessible: string[] }) =>
    (() => ({
      getMyAccessRules: { call: async () => ({ accessRules: rules }) },
      listMyAccessibleResources: { call: async () => ({ accessibleIds: accessible }) },
    })) as unknown as PluginClientFactory;

  it("a holder of the global manage rule may edit every source", async () => {
    const ids = await loadEditableSourceIds({
      client: authClient({ rules: ["telemetry.source.manage"], accessible: [] }),
      ids: ["a", "b"],
    });
    expect([...ids].toSorted()).toEqual(["a", "b"]);
  });

  it("a team member may edit only the sources their team grant covers", async () => {
    const ids = await loadEditableSourceIds({
      client: authClient({ rules: [], accessible: ["b"] }),
      ids: ["a", "b"],
    });
    expect([...ids]).toEqual(["b"]);
  });

  it("hides a source the viewer can read but not change (the link opens the editor)", () => {
    const out = resolveTelemetryStoryLinks({
      links: [link("read-only")],
      sources: [{ id: "read-only", name: "prod-prometheus" }],
      editableIds: new Set(),
    });
    expect(out[storyLinkKey(link("read-only"))]).toBeNull();
  });
});

describe("resolveSourceTypeNames", () => {
  it("maps each qualified source type id to the type's own display name", async () => {
    const client = (() => ({
      listSourceTypes: {
        call: async () => ({
          sourceTypes: [
            { id: "metricstream.prometheus-scrape", displayName: "Prometheus scrape" },
            { id: "logstream.syslog", displayName: "Syslog listener" },
          ],
        }),
      },
    })) as unknown as PluginClientFactory;
    expect(await resolveSourceTypeNames({ client })).toEqual({
      "metricstream.prometheus-scrape": "Prometheus scrape",
      "logstream.syslog": "Syslog listener",
    });
  });
});
