import { describe, expect, it } from "bun:test";
import { checkTypeLabel, scheduleLabel } from "./check-type-label";

const http = {
  displayName: "HTTP or HTTPS",
  templates: [{ id: "website", label: "Website or API", collectors: [{ collectorId: "healthcheck-http.request" }] }],
};
const script = {
  displayName: "Script",
  templates: [
    { id: "typescript", label: "TypeScript script", collectors: [{ collectorId: "healthcheck-script.inline-script" }] },
    { id: "shell", label: "Shell script", collectors: [{ collectorId: "healthcheck-script.execute" }] },
  ],
};

// Regression (final UX critique L4): the type chip and the title/list named
// the same check differently.
describe("checkTypeLabel", () => {
  it("names a check after the template it starts like", () => {
    expect(checkTypeLabel({ strategy: http, collectorIds: ["healthcheck-http.request"] })).toBe("Website or API");
    expect(checkTypeLabel({ strategy: script, collectorIds: ["healthcheck-script.inline-script"] })).toBe("TypeScript script");
    expect(checkTypeLabel({ strategy: script, collectorIds: ["healthcheck-script.execute", "x.y"] })).toBe("Shell script");
  });

  it("falls back to the strategy name when no template (or several) fit", () => {
    expect(checkTypeLabel({ strategy: script, collectorIds: ["other.collector"] })).toBe("Script");
    expect(checkTypeLabel({ strategy: script, collectorIds: [] })).toBe("Script");
    expect(checkTypeLabel({ strategy: { displayName: "Ping" }, collectorIds: [] })).toBe("Ping");
    expect(checkTypeLabel({ strategy: http, collectorIds: [] })).toBe("Website or API");
    expect(checkTypeLabel({ strategy: undefined, collectorIds: [] })).toBeUndefined();
  });
});

// Regression (e2e healthcheck.spec): preset plugins append templates that start
// with the same collector (Elasticsearch, RabbitMQ on HTTP). The list must keep
// naming a plain HTTP check "Website or API", not fall back to "HTTP or HTTPS".
describe("checkTypeLabel with preset templates", () => {
  const withPresets = {
    ...http,
    templates: [
      ...http.templates,
      { id: "elasticsearch", label: "Elasticsearch cluster health", collectors: [{ collectorId: "healthcheck-http.request" }] },
      { id: "rabbitmq", label: "RabbitMQ", collectors: [{ collectorId: "healthcheck-http.request" }] },
    ],
  };
  it("prefers the strategy's own template when several start the same way", () => {
    expect(checkTypeLabel({ strategy: withPresets, collectorIds: ["healthcheck-http.request"] })).toBe("Website or API");
    expect(checkTypeLabel({ strategy: withPresets, collectorIds: [] })).toBe("Website or API");
  });
});

describe("scheduleLabel", () => {
  it("reads like the editor summary, not raw seconds", () => {
    expect(scheduleLabel({ intervalSeconds: 60 })).toBe("Every minute");
    expect(scheduleLabel({ intervalSeconds: 300 })).toBe("Every 5 minutes");
    expect(scheduleLabel({ intervalSeconds: 60, paused: true })).toBe("Paused");
  });
});
