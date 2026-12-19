import { describe, expect, it } from "bun:test";

import { MCP_WRITE_TOOLS_SCOPES } from "@checkstack/auth-common";

import {
  BACKSTAGE_OAUTH_CLIENT_TYPE,
  BACKSTAGE_OAUTH_REDIRECT_PATH,
  BACKSTAGE_OAUTH_REGISTRATION_METHOD,
  BACKSTAGE_OAUTH_SCOPES,
  BACKSTAGE_OAUTH_TOKEN_ENDPOINT_AUTH_METHOD,
  BACKSTAGE_STATIC_CLIENT_CONFIG,
} from "./index";

describe("Backstage OAuth constants", () => {
  it("registers once via DCR as a confidential client", () => {
    expect(BACKSTAGE_OAUTH_REGISTRATION_METHOD).toBe("dynamic_client_registration");
    expect(BACKSTAGE_OAUTH_CLIENT_TYPE).toBe("confidential");
    expect(BACKSTAGE_OAUTH_TOKEN_ENDPOINT_AUTH_METHOD).toBe("client_secret_basic");
  });

  it("requests identity, offline access and the read-only scope set", () => {
    expect(BACKSTAGE_OAUTH_SCOPES).toContain("openid");
    expect(BACKSTAGE_OAUTH_SCOPES).toContain("offline_access");
    expect(BACKSTAGE_OAUTH_SCOPES).toContain("checkstack:read");
    expect(BACKSTAGE_OAUTH_SCOPES).toContain(MCP_WRITE_TOOLS_SCOPES.none);
    // Viewer reads never get a write scope beyond the explicit `none`.
    expect(BACKSTAGE_OAUTH_SCOPES).not.toContain(MCP_WRITE_TOOLS_SCOPES.all);
    expect(BACKSTAGE_OAUTH_SCOPES).not.toContain(MCP_WRITE_TOOLS_SCOPES["non-destructive"]);
  });

  it("uses a dedicated callback path and a static-client fallback", () => {
    expect(BACKSTAGE_OAUTH_REDIRECT_PATH).toBe("/api/checkstack/oauth/callback");
    expect(BACKSTAGE_STATIC_CLIENT_CONFIG.clientId).toBe("checkstack.clientId");
    expect(BACKSTAGE_STATIC_CLIENT_CONFIG.clientSecret).toBe("checkstack.clientSecret");
  });
});
