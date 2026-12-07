import { describe, expect, it, mock } from "bun:test";
import { access } from "@checkstack/common";
import type { SignalService } from "@checkstack/signal-common";
import { draftsFromLegacyMap, signalToDraft } from "./legacy";
import { withTriageNotify } from "./notify";
import { createTriageChangeNotifier } from "./extension-points";

const rule = access("incident", "read", "x", { pluginId: "incident" });

describe("signalToDraft", () => {
  it("maps a legacy signal and qualifies its access rule", () => {
    expect(
      signalToDraft({
        systemId: "s1",
        dedupeKey: "inc-1",
        kind: "incident",
        severity: "critical",
        signal: {
          source: "incident",
          tone: "error",
          status: "down",
          label: "Critical incident",
          detail: "Elevated 5xx",
          href: "/incident/inc-1",
          accessRule: rule,
          since: "2026-12-07T10:00:00.000Z",
        },
        extra: { relatedIncidentId: "inc-1" },
      }),
    ).toEqual({
      systemId: "s1",
      dedupeKey: "inc-1",
      kind: "incident",
      severity: "critical",
      status: "down",
      title: "Critical incident",
      detail: "Elevated 5xx",
      href: "/incident/inc-1",
      since: "2026-12-07T10:00:00.000Z",
      accessRule: "incident.incident.read",
      relatedIncidentId: "inc-1",
    });
  });

  it("derives the severity from the tone by default", () => {
    expect(
      signalToDraft({
        systemId: "s",
        dedupeKey: "k",
        signal: { source: "x", tone: "warn", label: "l" },
      }).severity,
    ).toBe("warn");
  });

  it("converts a whole legacy map with label+detail keys", () => {
    const drafts = draftsFromLegacyMap({
      signals: {
        a: [
          { source: "x", tone: "error", label: "Down", detail: "one" },
          { source: "x", tone: "info", label: "Note" },
        ],
      },
    });
    expect(drafts.map((d) => d.dedupeKey)).toEqual(["Down:one", "Note:"]);
  });
});

describe("withTriageNotify", () => {
  it("notifies triage only for the watched broadcast signals", async () => {
    const inner: SignalService = {
      broadcast: mock(async () => {}),
      sendToUser: mock(async () => {}),
      sendToUsers: mock(async () => {}),
      sendToAuthorizedUsers: mock(async () => {}),
    };
    const notifier = createTriageChangeNotifier();
    const listener = mock(() => {});
    notifier.subscribe(listener);
    const wrapped = withTriageNotify({
      signalService: inner,
      signals: [{ id: "incident.updated" }],
      notifier,
    });
    const watched = { id: "incident.updated", pluginId: "incident", payloadSchema: undefined as never };
    const other = { id: "incident.other", pluginId: "incident", payloadSchema: undefined as never };
    await wrapped.broadcast(watched, {});
    await wrapped.broadcast(other, {});
    await wrapped.sendToUser(watched, "u", {});
    expect(inner.broadcast).toHaveBeenCalledTimes(2);
    expect(inner.sendToUser).toHaveBeenCalledTimes(1);
    expect(listener).toHaveBeenCalledTimes(1);
  });
});
