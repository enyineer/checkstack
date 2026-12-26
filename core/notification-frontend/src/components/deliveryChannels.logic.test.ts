import { beforeAll, describe, expect, it } from "bun:test";
import { loadAjv } from "@checkstack/ui";
import type { JsonSchema } from "@checkstack/ui";
import {
  channelDraftDirty,
  channelKeptSecrets,
  channelRows,
  channelSaveSummary,
  channelStatus,
  channelTestDisabledReason,
  channelTestInput,
  configDraftChanged,
  hasConfigFields,
  layoutSummary,
  statusBadgeOf,
  type DeliveryStrategy,
} from "./deliveryChannels.logic";

// Ajv loads lazily in the app (forms prime it on mount); prime it for sync calls.
beforeAll(async () => {
  await loadAjv();
});

const schema = {
  type: "object",
  properties: {
    host: { type: "string", title: "Host" },
    password: { type: "string", title: "Password", "x-secret": true },
  },
  required: ["host", "password"],
} as unknown as JsonSchema;

function strategy(overrides: Partial<DeliveryStrategy> = {}): DeliveryStrategy {
  return {
    qualifiedId: "notification-smtp.smtp",
    displayName: "Email",
    ownerPluginId: "notification-smtp",
    contactResolution: { type: "auth-email" },
    requiresUserConfig: false,
    requiresOAuthLink: false,
    configSchema: schema as unknown as Record<string, unknown>,
    enabled: false,
    configured: true,
    delivery: { state: "unknown" },
    storedSecretFields: [],
    ...overrides,
  };
}

describe("config presence", () => {
  it("knows whether a channel has settings", () => {
    expect(hasConfigFields({ strategy: strategy() })).toBe(true);
    expect(hasConfigFields({ strategy: strategy({ configSchema: { type: "object", properties: {} } }) })).toBe(false);
    expect(hasConfigFields({ strategy: strategy({ configSchema: {} }) })).toBe(false);
  });

});

describe("channelStatus", () => {
  const failing = { state: "failing" as const, reason: "The mail server refused the connection." };
  it("takes the server's verdict, whatever the form's schema says", () => {
    // A webhook channel: its one field has a default, so nothing is missing.
    expect(
      channelStatus({
        strategy: { configured: true, enabled: true, delivery: { state: "working" } },
      }),
    ).toBe("working");
  });
  it("is not set up while a needed setting is missing, even when it is on", () => {
    expect(
      channelStatus({ strategy: { configured: false, enabled: true, delivery: failing } }),
    ).toBe("not-set-up");
  });
  it("is off when it is switched off, however it did before", () => {
    expect(
      channelStatus({ strategy: { configured: true, enabled: false, delivery: failing } }),
    ).toBe("off");
  });
  it("is never green without a delivery that arrived", () => {
    const status = channelStatus({
      strategy: { configured: true, enabled: true, delivery: { state: "unknown" } },
    });
    expect(statusBadgeOf({ status })).toEqual({
      status: "neutral",
      label: "On, not used lately",
    });
  });
  it("maps each status to words", () => {
    const words = (["not-set-up", "off", "working", "not-working"] as const).map(
      (status) => statusBadgeOf({ status }).label,
    );
    expect(words).toEqual(["Not set up", "Off", "Working", "Not working"]);
  });
});

describe("channelRows", () => {
  it("sorts by name and picks Set up or Edit", () => {
    const rows = channelRows({
      strategies: [
        strategy({ qualifiedId: "b", displayName: "Slack", description: "Post to Slack.", enabled: true, delivery: { state: "failing", reason: "invalid_auth" } }),
        strategy({ qualifiedId: "a", displayName: "Email", configured: false }),
      ],
    });
    expect(rows.map((row) => row.name)).toEqual(["Email", "Slack"]);
    expect(rows[0]).toMatchObject({ actionLabel: "Set up", status: "not-set-up", reason: undefined, description: "Uses each person's sign-in email" });
    expect(rows[1]).toMatchObject({ actionLabel: "Edit", status: "not-working", reason: "invalid_auth", description: "Post to Slack." });
  });
});

describe("channelKeptSecrets", () => {
  it("keeps only the secrets the server says are stored", () => {
    expect(
      channelKeptSecrets({
        strategy: strategy({ config: { host: "h" }, storedSecretFields: ["password"] }),
      }),
    ).toEqual(["password"]);
  });
  it("keeps an optional secret that was never saved as empty, not stored", () => {
    expect(
      channelKeptSecrets({ strategy: strategy({ config: { host: "h" }, storedSecretFields: [] }) }),
    ).toEqual([]);
  });
  it("keeps none before the first save", () => {
    expect(channelKeptSecrets({ strategy: strategy() })).toEqual([]);
  });
});

describe("dirty", () => {
  it("treats blank and missing the same", () => {
    expect(configDraftChanged({ initial: { a: "" }, value: {} })).toBe(false);
    expect(configDraftChanged({ initial: { a: "x" }, value: { a: "y" } })).toBe(true);
  });
  it("includes the layout and the enabled switch", () => {
    const base = { config: { a: 1 }, layout: {}, enabled: false };
    expect(channelDraftDirty({ initial: base, draft: base })).toBe(false);
    expect(channelDraftDirty({ initial: base, draft: { ...base, enabled: true } })).toBe(true);
    expect(channelDraftDirty({ initial: base, draft: { ...base, layout: { logo: "x" } } })).toBe(true);
  });
});

describe("copy", () => {
  it("says what saving does", () => {
    expect(channelSaveSummary({ name: "Email", enabled: true, wasEnabled: false })).toContain("turns the channel on");
    expect(channelSaveSummary({ name: "Email", enabled: false, wasEnabled: true })).toContain("turns the channel off");
    expect(channelSaveSummary({ name: "Email", enabled: false, wasEnabled: false })).toContain("stays off");
  });
  it("explains why the test cannot run", () => {
    expect(channelTestDisabledReason({ issueCount: 0 })).toBeUndefined();
    expect(channelTestDisabledReason({ issueCount: 2 })).toContain("Fix the settings");
  });
  it("summarizes the layout", () => {
    expect(layoutSummary({ value: {} })).toBe("Default layout");
    expect(layoutSummary({ value: { logo: "x", color: "" } })).toBe("1 option set");
  });
});

describe("channelTestInput", () => {
  it("leaves a blank kept secret out so the server keeps the stored one", () => {
    const result = channelTestInput({
      strategyId: "s",
      schema,
      value: { host: "smtp.example.com", password: "" },
      keptSecrets: ["password"],
    });
    expect(result).toEqual({ ok: true, input: { strategyId: "s", config: { host: "smtp.example.com" } } });
  });
  it("sends a typed secret", () => {
    const result = channelTestInput({
      strategyId: "s",
      schema,
      value: { host: "h", password: "new" },
      keptSecrets: ["password"],
    });
    expect(result).toMatchObject({ ok: true, input: { config: { host: "h", password: "new" } } });
  });
  it("returns the field errors of an incomplete draft", () => {
    const result = channelTestInput({ strategyId: "s", schema, value: { host: "h" }, keptSecrets: [] });
    expect(result.ok).toBe(false);
  });
});
