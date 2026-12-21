import { describe, expect, it } from "bun:test";
import { storyLinkKey } from "@checkstack/problems-common";
import type { PluginClientFactory } from "@checkstack/frontend-api";
import { resolveSourceTypeNames, resolveTelemetryStoryLinks } from "./story-links";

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
    });
    expect(out[storyLinkKey(link("src-1"))]).toEqual({
      name: "prod-prometheus",
      href: "/settings/telemetry/source/src-1",
    });
  });

  it("hides a source the viewer cannot read", () => {
    const out = resolveTelemetryStoryLinks({ links: [link("secret")], sources: [] });
    expect(out[storyLinkKey(link("secret"))]).toBeNull();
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
