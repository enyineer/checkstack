import "@checkstack/test-utils-frontend/setup";
import { afterEach, beforeEach, describe, expect, it } from "bun:test";
import { cleanup, renderProblemEvidence } from "@checkstack/test-utils-frontend";
import { waitFor } from "@testing-library/react";
import {
  registerDisplayNameNamespace,
  unregisterDisplayNameNamespace,
} from "@checkstack/frontend-api/host";
import { TELEMETRY_SOURCE_TYPE_NAMES } from "./story-links";
import { telemetrySourceFailingEvidence } from "./problem-evidence";

beforeEach(() =>
  registerDisplayNameNamespace({
    pluginId: "telemetry",
    def: {
      namespace: TELEMETRY_SOURCE_TYPE_NAMES,
      noun: "source type",
      resolve: async ({ ids }) =>
        Object.fromEntries(ids.filter((id) => id === "metricstream.prometheus-scrape").map((id) => [id, "Prometheus scrape"])),
    },
  }),
);
afterEach(() => {
  cleanup();
  unregisterDisplayNameNamespace({ namespace: TELEMETRY_SOURCE_TYPE_NAMES });
});

describe("telemetrySourceFailingEvidence", () => {
  it("renders the stored evidence with the source type's display name, never its id", async () => {
    const { container, empty } = renderProblemEvidence({
      renderer: telemetrySourceFailingEvidence,
      evidence: {"sourceName": "prod-otel", "sourceTypeId": "metricstream.prometheus-scrape", "consecutiveFailures": 3, "lastError": "timeout"},
    });
    expect(empty).toBe(false);
    await waitFor(() => expect(container.textContent).toContain("Prometheus scrape"));
    const text = container.textContent ?? "";
    expect(text).toContain("prod-otel");
    expect(text).toContain("3");
    expect(text).toContain("timeout");
    expect(text).not.toContain("metricstream.prometheus-scrape");
  });

  it("says Unknown source type for a type that no longer exists, still without its id", async () => {
    const { container } = renderProblemEvidence({
      renderer: telemetrySourceFailingEvidence,
      evidence: {"sourceName": "prod-otel", "sourceTypeId": "gone.type", "consecutiveFailures": 3, "lastError": null},
    });
    await waitFor(() => expect(container.textContent).toContain("Unknown source type"));
    expect(container.textContent).not.toContain("gone.type");
  });

  it("renders the optional and nullable fields' fallbacks", () => {
    const { text, empty } = renderProblemEvidence({
      renderer: telemetrySourceFailingEvidence,
      evidence: {"sourceName": "prod-otel", "sourceTypeId": "metricstream.prometheus-scrape", "consecutiveFailures": 3, "lastError": null},
    });
    expect(empty).toBe(false);
    expect(text).not.toContain("Last error");
  });

  it("renders nothing for evidence that no longer matches the kind", () => {
    const { empty } = renderProblemEvidence({
      renderer: telemetrySourceFailingEvidence,
      evidence: { unrelated: true },
    });
    expect(empty).toBe(true);
  });
});
