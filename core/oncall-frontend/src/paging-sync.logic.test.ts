import { describe, expect, test } from "bun:test";
import {
  changeDraftConnection,
  changeDraftProvider,
  describeTarget,
  emptyTargetDraft,
  syncProviderLabel,
  targetDraftIssues,
} from "./paging-sync.logic";

const providers = [{ id: "oncall-pagerduty.pagerduty", label: "PagerDuty" }];

describe("paging-sync target draft", () => {
  test("asks for the provider, then the connection, then a name", () => {
    expect(targetDraftIssues({ draft: emptyTargetDraft() })).toEqual([
      "Pick the incident system to mirror pages to.",
      "Give the target a name.",
    ]);
    const withProvider = changeDraftProvider({
      draft: emptyTargetDraft(),
      providerId: "oncall-pagerduty.pagerduty",
    });
    expect(targetDraftIssues({ draft: withProvider })).toEqual([
      "Pick the connection to sign in with.",
      "Give the target a name.",
    ]);
    const ready = {
      ...changeDraftConnection({ draft: withProvider, connectionId: "c1" }),
      name: " Prod ",
    };
    expect(targetDraftIssues({ draft: ready })).toEqual([]);
    expect(targetDraftIssues({ draft: { ...ready, name: "   " } })).toEqual([
      "Give the target a name.",
    ]);
  });

  test("changing the provider forgets the connection and service; changing the connection forgets the service", () => {
    const full = {
      name: "Prod",
      providerId: "oncall-pagerduty.pagerduty",
      connectionId: "c1",
      externalServiceId: "P123",
    };
    expect(
      changeDraftProvider({
        draft: full,
        providerId: "oncall-opsgenie.opsgenie",
      }),
    ).toEqual({
      name: "Prod",
      providerId: "oncall-opsgenie.opsgenie",
      connectionId: "",
      externalServiceId: "",
    });
    expect(changeDraftConnection({ draft: full, connectionId: "c2" })).toEqual({
      ...full,
      connectionId: "c2",
      externalServiceId: "",
    });
    expect(changeDraftConnection({ draft: full, connectionId: "c1" })).toBe(
      full,
    );
    expect(
      changeDraftProvider({ draft: full, providerId: full.providerId }),
    ).toBe(full);
  });

  test("names a target in one line", () => {
    expect(
      describeTarget({
        target: {
          name: "Prod pager",
          providerId: "oncall-pagerduty.pagerduty",
          externalServiceId: "P123",
          enabled: false,
        },
        providers,
      }),
    ).toBe("Prod pager: PagerDuty, service P123, paused");
    expect(syncProviderLabel({ providerId: "x.unknown", providers })).toBe(
      "Unknown",
    );
  });
});
