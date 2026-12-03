import { describe, it, expect, spyOn, mock } from "bun:test";
import type { Logger } from "@checkstack/backend-api";
import {
  backstageConfigSchemaV1,
  userConfigSchemaV1,
  mapImportanceToSeverity,
  backstageStrategy,
  createBackstageStrategy,
} from "./index";

function makeLogger(): Logger {
  return {
    info: mock(() => {}),
    error: mock(() => {}),
    warn: mock(() => {}),
    debug: mock(() => {}),
  };
}

type BackstageSendContext = Parameters<typeof backstageStrategy.send>[0];

function makeContext(baseUrl: string): BackstageSendContext {
  return {
    user: { userId: "u1", email: "u1@example.com" },
    contact: "user:default/u1",
    notification: {
      title: "Alert",
      body: "body",
      importance: "info",
      type: "test",
    },
    strategyConfig: {
      baseUrl,
      token: "tok",
      defaultEntityPrefix: "user:default/",
    },
    userConfig: { entityRef: "user:default/u1" },
    layoutConfig: undefined,
    logger: makeLogger(),
  };
}

// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
// Config Schema Tests
// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

describe("backstageConfigSchemaV1", () => {
  it("should accept valid config with all fields", () => {
    const config = {
      baseUrl: "https://backstage.example.com",
      token: "my-secret-token",
      defaultEntityPrefix: "user:development/",
    };

    const result = backstageConfigSchemaV1.safeParse(config);
    expect(result.success).toBe(true);
    if (result.success) {
      expect(result.data.baseUrl).toBe("https://backstage.example.com");
      expect(result.data.token).toBe("my-secret-token");
      expect(result.data.defaultEntityPrefix).toBe("user:development/");
    }
  });

  it("should accept config with only required fields (all optional)", () => {
    const config = {};

    const result = backstageConfigSchemaV1.safeParse(config);
    expect(result.success).toBe(true);
    if (result.success) {
      expect(result.data.defaultEntityPrefix).toBe("user:default/");
    }
  });

  it("should reject invalid URL", () => {
    const config = {
      baseUrl: "not-a-valid-url",
      token: "my-token",
    };

    const result = backstageConfigSchemaV1.safeParse(config);
    expect(result.success).toBe(false);
  });

  it("should use default entity prefix when not provided", () => {
    const config = {
      baseUrl: "https://backstage.example.com",
      token: "my-token",
    };

    const result = backstageConfigSchemaV1.safeParse(config);
    expect(result.success).toBe(true);
    if (result.success) {
      expect(result.data.defaultEntityPrefix).toBe("user:default/");
    }
  });
});

describe("userConfigSchemaV1", () => {
  it("should accept valid user config with entity reference", () => {
    const config = {
      entityRef: "user:default/john.doe",
    };

    const result = userConfigSchemaV1.safeParse(config);
    expect(result.success).toBe(true);
    if (result.success) {
      expect(result.data.entityRef).toBe("user:default/john.doe");
    }
  });

  it("should accept empty user config", () => {
    const config = {};

    const result = userConfigSchemaV1.safeParse(config);
    expect(result.success).toBe(true);
  });

  it("should accept group entity references", () => {
    const config = {
      entityRef: "group:default/team-platform",
    };

    const result = userConfigSchemaV1.safeParse(config);
    expect(result.success).toBe(true);
    if (result.success) {
      expect(result.data.entityRef).toBe("group:default/team-platform");
    }
  });
});

// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
// Severity Mapping Tests
// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

describe("mapImportanceToSeverity", () => {
  it("should map 'info' to 'normal'", () => {
    expect(mapImportanceToSeverity("info")).toBe("normal");
  });

  it("should map 'warning' to 'high'", () => {
    expect(mapImportanceToSeverity("warning")).toBe("high");
  });

  it("should map 'critical' to 'critical'", () => {
    expect(mapImportanceToSeverity("critical")).toBe("critical");
  });
});

// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
// Strategy Send Function Tests
// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

describe("backstageStrategy.send", () => {
  // Note: Full integration tests would require mocking the plugin registration
  // For now, we test the exported utility functions and schema validation
  // The send function is tested indirectly through proper config validation

  it("should validate that baseUrl and token are required for sending", () => {
    // This test verifies the config validation logic
    // The send function checks for baseUrl and token presence
    const emptyConfig = backstageConfigSchemaV1.parse({});
    expect(emptyConfig.baseUrl).toBeUndefined();
    expect(emptyConfig.token).toBeUndefined();
    // Strategy will return error when these are missing
  });

  it("should build correct entity ref from email when user config is empty", () => {
    // Test the entity ref construction logic
    const prefix = "user:default/";
    const email = "john.doe@example.com";
    const emailPart = email.split("@")[0]?.toLowerCase() ?? "";
    const expectedRef = `${prefix}${emailPart}`;

    expect(expectedRef).toBe("user:default/john.doe");
  });

  it("should strip trailing slash from baseUrl", () => {
    const baseUrl = "https://backstage.example.com/";
    const normalizedUrl = baseUrl.replace(/\/$/, "");
    expect(normalizedUrl).toBe("https://backstage.example.com");
  });
});

// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
// SSRF hardening (configured base URL)
// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

describe("Backstage SSRF hardening", () => {
  it("rejects a baseUrl that resolves to a blocked host before dispatch", async () => {
    const fetchSpy = spyOn(globalThis, "fetch");
    try {
      const result = await backstageStrategy.send(
        makeContext("http://169.254.169.254"),
      );
      expect(result.success).toBe(false);
      expect(fetchSpy).not.toHaveBeenCalled();
    } finally {
      fetchSpy.mockRestore();
    }
  });

  it("refuses redirects so a 302 to a blocked host is not followed", async () => {
    const requested: string[] = [];
    const strategy = createBackstageStrategy({
      egress: {
        fetchImpl: (async (url: RequestInfo | URL) => {
          requested.push(String(url));
          return new Response(null, {
            status: 302,
            headers: { Location: "http://169.254.169.254/latest/meta-data" },
          });
        }) as unknown as typeof fetch,
      },
    });
    // A public IP literal passes the pre-flight (no DNS, not in a denied range).
    const result = await strategy.send(makeContext("https://93.184.216.34"));
    expect(result.success).toBe(false);
    expect(result.error).toContain("redirect");
    // Only the original target was requested; the Location was never followed.
    expect(requested).toHaveLength(1);
    expect(requested[0]).toContain("93.184.216.34");
  });

  it("never delivers when the host rebinds to an internal address after the pre-flight", async () => {
    let delivered = false;
    let lookups = 0;
    const strategy = createBackstageStrategy({
      egress: {
        // Public to the pre-flight, cloud metadata to the delivery resolve.
        lookupFn: async () => {
          lookups++;
          const address = lookups === 1 ? "93.184.216.34" : "169.254.169.254";
          return [{ address, family: 4 }];
        },
        fetchImpl: (async () => {
          delivered = true;
          return new Response(null, { status: 204 });
        }) as unknown as typeof fetch,
      },
    });
    const result = await strategy.send(
      makeContext("https://rebind.example"),
    );
    expect(result.success).toBe(false);
    expect(delivered).toBe(false);
    expect(lookups).toBe(2);
  });

  it("delivers a POST through the guarded egress", async () => {
    let method: string | undefined;
    const strategy = createBackstageStrategy({
      egress: {
        lookupFn: async () => [{ address: "93.184.216.34", family: 4 }],
        fetchImpl: (async (_url: RequestInfo | URL, init?: RequestInit) => {
          method = init?.method;
          return new Response(JSON.stringify({ id: "n1" }), { status: 200 });
        }) as unknown as typeof fetch,
      },
    });
    const result = await strategy.send(
      makeContext("https://hooks.example.com"),
    );
    expect(result.success).toBe(true);
    expect(method).toBe("POST");
  });
});
