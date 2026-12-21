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
  isConfigMissing,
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

  it("is missing only with required fields and nothing saved", () => {
    expect(isConfigMissing({ strategy: strategy() })).toBe(true);
    expect(isConfigMissing({ strategy: strategy({ config: { host: "h" } }) })).toBe(false);
    const optionalOnly = { type: "object", properties: { a: { type: "string" } } };
    expect(isConfigMissing({ strategy: strategy({ configSchema: optionalOnly }) })).toBe(false);
    expect(isConfigMissing({ strategy: strategy({ configSchema: { type: "object", properties: {} } }) })).toBe(false);
  });
});

describe("channelStatus", () => {
  it("is Enabled when on and configured", () => {
    expect(channelStatus({ strategy: strategy({ enabled: true, config: { host: "h" } }) })).toBe("enabled");
  });
  it("is Disabled when off but configured", () => {
    expect(channelStatus({ strategy: strategy({ config: { host: "h" } }) })).toBe("disabled");
  });
  it("is Not configured while required settings are missing, even when on", () => {
    expect(channelStatus({ strategy: strategy({ enabled: true }) })).toBe("not-configured");
  });
  it("maps each status to a word", () => {
    expect(statusBadgeOf({ status: "enabled" }).label).toBe("Enabled");
    expect(statusBadgeOf({ status: "disabled" }).label).toBe("Disabled");
    expect(statusBadgeOf({ status: "not-configured" }).label).toBe("Not configured");
  });
});

describe("channelRows", () => {
  it("sorts by name and picks Set up or Edit", () => {
    const rows = channelRows({
      strategies: [
        strategy({ qualifiedId: "b", displayName: "Slack", description: "Post to Slack.", config: { host: "x" }, enabled: true }),
        strategy({ qualifiedId: "a", displayName: "Email" }),
      ],
    });
    expect(rows.map((row) => row.name)).toEqual(["Email", "Slack"]);
    expect(rows[0]).toMatchObject({ actionLabel: "Set up", status: "not-configured", description: "Uses each person's sign-in email" });
    expect(rows[1]).toMatchObject({ actionLabel: "Edit", status: "enabled", description: "Post to Slack." });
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
  it("summarises the layout", () => {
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
