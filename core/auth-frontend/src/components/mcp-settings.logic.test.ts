import { describe, expect, test } from "bun:test";
import {
  buildMcpEndpointUrl,
  buildClaudeMcpAddCommand,
  isMcpSettingsDirty,
  validateMcpSettingsDraft,
  describeMcpServerState,
  MCP_ENDPOINT_PATH,
  accessTokenTtlUnit,
  refreshTokenTtlUnit,
  buildMcpClientSetups,
  MCP_SERVER_NAME,
} from "./mcp-settings.logic";

describe("buildMcpClientSetups", () => {
  const url = "https://checkstack.example.com/api/ai/mcp";
  const setups = buildMcpClientSetups({ url });
  const byId = (id: string) => setups.find((s) => s.id === id);

  test("covers the documented clients with unique ids", () => {
    expect(setups.map((s) => s.id)).toEqual([
      "claude-code",
      "opencode",
      "codex",
      "vscode",
      "claude-apps",
      "other",
    ]);
  });

  test("every client gets the endpoint and a sign-in hint", () => {
    for (const setup of setups) {
      // Exact token match (not a substring check): split each snippet into
      // whitespace / quote-delimited tokens and require the endpoint as one.
      const tokens = setup.snippets.flatMap((s) => s.value.split(/[\s"]+/));
      expect(tokens).toContain(url);
      expect(setup.signIn.length).toBeGreaterThan(20);
    }
  });

  test("Claude Code uses the http transport one-liner", () => {
    expect(byId("claude-code")?.snippets[0]?.value).toBe(
      `claude mcp add --transport http ${MCP_SERVER_NAME} ${url}`,
    );
  });

  test("opencode adds a remote server, then runs its OAuth sign-in", () => {
    expect(byId("opencode")?.snippets.map((s) => s.value)).toEqual([
      `opencode mcp add checkstack --url ${url}`,
      "opencode mcp auth checkstack",
    ]);
  });

  test("Codex config is valid TOML with a quoted url, plus the login command", () => {
    expect(byId("codex")?.snippets.map((s) => s.value)).toEqual([
      `[mcp_servers.checkstack]\nurl = "${url}"`,
      "codex mcp login checkstack",
    ]);
  });

  test("VS Code config is parseable JSON with an http server", () => {
    const json = byId("vscode")?.snippets[0]?.value ?? "";
    expect(JSON.parse(json)).toEqual({
      mcpServers: { checkstack: { type: "http", url } },
    });
  });
});

const saved = {
  enabled: false,
  allowDynamicClientRegistration: false,
  dcrRateLimitMax: 5,
  dcrRateLimitWindowSeconds: 3600,
  writeTools: "all" as const,
  accessTokenTtlSeconds: 3600,
  refreshTokenTtlSeconds: 30 * 86_400,
};

describe("buildMcpEndpointUrl", () => {
  test("appends the MCP path to the instance base URL", () => {
    expect(buildMcpEndpointUrl({ baseUrl: "https://checkstack.example.com" })).toBe(
      "https://checkstack.example.com/api/ai/mcp",
    );
    expect(MCP_ENDPOINT_PATH).toBe("/api/ai/mcp");
  });

  test("tolerates trailing slashes on the base URL", () => {
    expect(buildMcpEndpointUrl({ baseUrl: "http://localhost:3000//" })).toBe(
      "http://localhost:3000/api/ai/mcp",
    );
  });

  test("keeps a sub-path base URL", () => {
    expect(buildMcpEndpointUrl({ baseUrl: "https://x.io/checkstack/" })).toBe(
      "https://x.io/checkstack/api/ai/mcp",
    );
  });
});

describe("buildClaudeMcpAddCommand", () => {
  test("builds the claude CLI connect hint for the endpoint", () => {
    expect(
      buildClaudeMcpAddCommand({ url: "https://x.io/api/ai/mcp" }),
    ).toBe("claude mcp add --transport http checkstack https://x.io/api/ai/mcp");
  });
});

describe("isMcpSettingsDirty", () => {
  test("is false when nothing changed", () => {
    expect(isMcpSettingsDirty({ saved, draft: { ...saved } })).toBe(false);
  });

  test("is true when any field changed", () => {
    expect(isMcpSettingsDirty({ saved, draft: { ...saved, enabled: true } })).toBe(true);
    expect(
      isMcpSettingsDirty({ saved, draft: { ...saved, dcrRateLimitMax: 6 } }),
    ).toBe(true);
    expect(
      isMcpSettingsDirty({ saved, draft: { ...saved, writeTools: "none" } }),
    ).toBe(true);
    expect(
      isMcpSettingsDirty({
        saved,
        draft: { ...saved, refreshTokenTtlSeconds: 7 * 86_400 },
      }),
    ).toBe(true);
  });

  test("treats a not-yet-loaded saved state as clean", () => {
    expect(isMcpSettingsDirty({ saved: undefined, draft: saved })).toBe(false);
  });
});

describe("validateMcpSettingsDraft", () => {
  test("accepts a valid draft", () => {
    expect(validateMcpSettingsDraft({ draft: saved })).toEqual({ valid: true, errors: {} });
  });

  test("rejects non-positive or non-integer rate limits per field", () => {
    const result = validateMcpSettingsDraft({
      draft: { ...saved, dcrRateLimitMax: 0, dcrRateLimitWindowSeconds: 1.5 },
    });
    expect(result.valid).toBe(false);
    expect(Object.keys(result.errors).toSorted()).toEqual([
      "dcrRateLimitMax",
      "dcrRateLimitWindowSeconds",
    ]);
  });

  test("rejects NaN (an emptied number input)", () => {
    const result = validateMcpSettingsDraft({
      draft: { ...saved, dcrRateLimitMax: Number.NaN },
    });
    expect(result.valid).toBe(false);
    expect(result.errors.dcrRateLimitMax).toBeDefined();
  });
});

describe("describeMcpServerState", () => {
  test("off when the server is disabled, regardless of DCR", () => {
    expect(
      describeMcpServerState({
        settings: { ...saved, allowDynamicClientRegistration: true },
      }),
    ).toBe("disabled");
  });

  test("distinguishes open DCR from admin-registered clients only", () => {
    expect(describeMcpServerState({ settings: { ...saved, enabled: true } })).toBe(
      "enabled",
    );
    expect(
      describeMcpServerState({
        settings: { ...saved, enabled: true, allowDynamicClientRegistration: true },
      }),
    ).toBe("enabled-open-registration");
  });
});

describe("token lifetimes", () => {
  test("edits the access token in minutes and the refresh token in days", () => {
    expect(accessTokenTtlUnit.toUnit(3600)).toBe(60);
    expect(accessTokenTtlUnit.fromUnit(15)).toBe(900);
    expect(refreshTokenTtlUnit.toUnit(30 * 86_400)).toBe(30);
    expect(refreshTokenTtlUnit.fromUnit(7)).toBe(7 * 86_400);
  });

  test("rejects lifetimes outside the bounds with a field message", () => {
    const result = validateMcpSettingsDraft({
      draft: {
        ...saved,
        accessTokenTtlSeconds: 60,
        refreshTokenTtlSeconds: 400 * 86_400,
      },
    });
    expect(result.valid).toBe(false);
    expect(result.errors.accessTokenTtlSeconds).toBe(
      "Enter between 5 and 1440 minutes.",
    );
    expect(result.errors.refreshTokenTtlSeconds).toBe(
      "Enter between 1 hour and 365 days.",
    );
  });
});
