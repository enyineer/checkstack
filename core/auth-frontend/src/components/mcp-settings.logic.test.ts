import { describe, expect, test } from "bun:test";
import {
  buildMcpEndpointUrl,
  buildClaudeMcpAddCommand,
  describeMcpServerState,
  MCP_ENDPOINT_PATH,
  buildMcpClientSetups,
  buildMcpToolsetUrl,
  MCP_SERVER_NAME,
  MCP_TOOLSET_NOTES,
} from "./mcp-settings.logic";

describe("buildMcpClientSetups", () => {
  const fullUrl = "https://checkstack.example.com/api/ai/mcp";
  const url = `${fullUrl}?toolset=compact`;
  const setups = buildMcpClientSetups({ url: fullUrl });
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

  test("every client gets the endpoint of its toolset and a sign-in hint", () => {
    for (const setup of setups) {
      // Exact token match (not a substring check): split each snippet into
      // whitespace / quote-delimited tokens and require the endpoint as one.
      const tokens = setup.snippets.flatMap((s) => s.value.split(/[\s"]+/));
      expect(tokens).toContain(setup.toolset === "compact" ? url : fullUrl);
      expect(MCP_TOOLSET_NOTES[setup.toolset].length).toBeGreaterThan(20);
      expect(setup.signIn.length).toBeGreaterThan(20);
    }
  });

  test("Claude Code uses the http transport one-liner with the FULL toolset", () => {
    // Its tool search loads tool definitions on demand, so the full list costs
    // no context and the model calls every tool natively.
    expect(byId("claude-code")?.toolset).toBe("full");
    expect(byId("claude-code")?.snippets[0]?.value).toBe(
      `claude mcp add --transport http ${MCP_SERVER_NAME} ${fullUrl}`,
    );
  });

  test("clients that load every tool up front get the compact toolset", () => {
    for (const id of ["opencode", "codex", "vscode", "claude-apps", "other"]) {
      expect(byId(id)?.toolset).toBe("compact");
    }
  });

  test("Other offers both endpoints, compact first", () => {
    expect(byId("other")?.snippets.map((s) => s.value)).toEqual([url, fullUrl]);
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

describe("buildMcpToolsetUrl", () => {
  const url = "https://x.io/api/ai/mcp";
  test("full is the plain endpoint", () => {
    expect(buildMcpToolsetUrl({ url, toolset: "full" })).toBe(url);
  });
  test("compact appends the toolset query parameter", () => {
    expect(buildMcpToolsetUrl({ url, toolset: "compact" })).toBe(
      `${url}?toolset=compact`,
    );
  });
});
