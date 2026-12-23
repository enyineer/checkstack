import { describe, expect, test } from "bun:test";
import { NATIVE_SCHEDULE_PROVIDER_ID } from "@checkstack/oncall-common";
import {
  NATIVE_PROVIDER,
  changeSource,
  describeMatch,
  externalSourceIssues,
  isExternalSource,
  nativeSource,
  providerLabel,
} from "./external-source.logic";

const providers = [
  { id: "oncall-goalert.goalert", label: "GoAlert" },
  { id: "oncall.native", label: "Checkstack" },
];

describe("external source", () => {
  test("the native provider is the qualified id oncall-common exports", () => {
    expect(NATIVE_PROVIDER).toBe(NATIVE_SCHEDULE_PROVIDER_ID);
    expect(NATIVE_PROVIDER).toBe("oncall.native");
  });

  test("a Checkstack schedule has nothing to pick", () => {
    expect(isExternalSource({ source: nativeSource() })).toBe(false);
    expect(externalSourceIssues({ source: nativeSource() })).toEqual([]);
  });

  test("asks for the connection first, then the schedule", () => {
    const picked = changeSource({
      source: nativeSource(),
      patch: { providerId: "oncall-goalert.goalert" },
    });
    expect(
      externalSourceIssues({ source: picked, providers }).map((i) => i.message),
    ).toEqual(["Choose the GoAlert connection to read from."]);
    const withConnection = changeSource({
      source: picked,
      patch: { connectionId: "c1" },
    });
    expect(
      externalSourceIssues({ source: withConnection, providers }).map(
        (i) => i.message,
      ),
    ).toEqual(["Choose the GoAlert schedule this one mirrors."]);
    expect(
      externalSourceIssues({
        source: {
          ...withConnection,
          externalScheduleId: "s1",
          externalScheduleName: "Rota",
        },
        providers,
      }),
    ).toEqual([]);
  });

  test("changing the connection forgets the schedule; changing the provider forgets both", () => {
    const full = {
      providerId: "oncall-goalert.goalert",
      connectionId: "c1",
      externalScheduleId: "s1",
      externalScheduleName: "Rota",
    };
    expect(
      changeSource({ source: full, patch: { connectionId: "c2" } }),
    ).toEqual({
      providerId: "oncall-goalert.goalert",
      connectionId: "c2",
      externalScheduleId: null,
      externalScheduleName: null,
    });
    expect(
      changeSource({ source: full, patch: { providerId: "oncall.native" } }),
    ).toEqual(nativeSource());
    expect(changeSource({ source: full, patch: { connectionId: "c1" } })).toBe(
      full,
    );
  });

  test("a provider is named by the label it declared, else by the local part of its id", () => {
    expect(
      providerLabel({ providerId: "oncall-goalert.goalert", providers }),
    ).toBe("GoAlert");
    // Provider list not loaded yet, or the plugin was uninstalled.
    expect(providerLabel({ providerId: "oncall-goalert.goalert" })).toBe(
      "Goalert",
    );
    expect(providerLabel({ providerId: "opsgenie" })).toBe("Opsgenie");
  });

  test("describes how a person resolves", () => {
    expect(describeMatch({ source: null, userName: null })).toMatch(
      /cannot be paged/,
    );
    expect(describeMatch({ source: "email", userName: "Ada" })).toBe(
      "Ada (matched by verified email)",
    );
    expect(describeMatch({ source: "manual", userName: null })).toBe(
      "a Checkstack user (mapped by hand)",
    );
  });
});
