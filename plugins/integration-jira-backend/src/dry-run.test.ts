import { describe, it, expect, mock } from "bun:test";
import { createMockLogger, createMockRpcClient } from "@checkstack/test-utils-backend";
import { connectionStoreRef, type ConnectionStore } from "@checkstack/integration-backend-api";
import type { RpcClient, ServiceRef } from "@checkstack/backend-api";
import type { Logger } from "@checkstack/common";

import { createJiraActions } from "./automations";
import { JIRA_PROVIDER_QUALIFIED_ID } from "./provider";

const BASE = "https://mycompany.atlassian.net";

const writes = {
  createConnection: mock(async () => undefined),
  updateConnection: mock(async () => undefined),
  deleteConnection: mock(async () => false),
  getConnectionWithCredentials: mock(async () => undefined),
  getConnectionForProvider: mock(async () => undefined),
};

function ctx({
  providerId = JIRA_PROVIDER_QUALIFIED_ID,
  configPreview = { authMode: "cloud", baseUrl: BASE, email: "u@example.com" },
  consumedArtifacts = {},
}: {
  providerId?: string;
  configPreview?: Record<string, unknown>;
  consumedArtifacts?: Record<string, unknown>;
} = {}) {
  const store = {
    getConnection: mock(async (id: string) =>
      id === "conn-1"
        ? {
            id,
            providerId,
            name: "Cloud",
            configPreview,
            createdAt: new Date(),
            updatedAt: new Date(),
          }
        : undefined,
    ),
    ...writes,
  } as unknown as ConnectionStore;
  return {
    runId: "r",
    automationId: "a",
    contextKey: null,
    logger: createMockLogger() as Logger,
    consumedArtifacts,
    getService: async <T>(ref: ServiceRef<T>): Promise<T> => {
      if (ref.id === connectionStoreRef.id) return store as unknown as T;
      throw new Error("unexpected service");
    },
    rpcClient: createMockRpcClient(),
  };
}

function action(id: string) {
  const found = createJiraActions().find((a) => a.id === id);
  if (!found?.dryRun) throw new Error(`${id} has no dryRun`);
  return found as typeof found & {
    dryRun: NonNullable<typeof found.dryRun>;
  };
}

/** Run `fn` with a fetch that fails the test if it is ever called. */
async function withNoNetwork<T>(fn: () => Promise<T>): Promise<T> {
  const original = globalThis.fetch;
  const spy = mock(async () => new Response("{}"));
  globalThis.fetch = spy as unknown as typeof fetch;
  try {
    const result = await fn();
    expect(spy).not.toHaveBeenCalled();
    expect(writes.createConnection).not.toHaveBeenCalled();
    expect(writes.updateConnection).not.toHaveBeenCalled();
    expect(writes.deleteConnection).not.toHaveBeenCalled();
    expect(writes.getConnectionWithCredentials).not.toHaveBeenCalled();
    expect(writes.getConnectionForProvider).not.toHaveBeenCalled();
    return result;
  } finally {
    globalThis.fetch = original;
  }
}

describe("jira.create_issue dryRun", () => {
  const config = {
    connectionId: "conn-1",
    projectKey: "OPS",
    issueTypeId: "10001",
    summary: "DB down",
    description: "Details",
    priorityId: "2",
    fieldMappings: [{ fieldKey: "labels", value: "a,b" }],
  };

  it("reports the exact request without any call", async () => {
    const result = await withNoNetwork(() =>
      action("create_issue").dryRun({ ...ctx(), config }),
    );
    expect(result.ok).toBe(true);
    expect(result.dryRun?.summary).toContain("OPS");
    const payload = result.dryRun?.payload as {
      method: string;
      url: string;
      headers: Record<string, string>;
      body: { fields: Record<string, unknown> };
      unresolvedFieldMappings: unknown[];
    };
    expect(payload.method).toBe("POST");
    expect(payload.url).toBe(`${BASE}/rest/api/3/issue`);
    expect(payload.headers.Authorization).toBe("[redacted]");
    expect(payload.body.fields.project).toEqual({ key: "OPS" });
    expect(payload.body.fields.priority).toEqual({ id: "2" });
    expect(payload.unresolvedFieldMappings).toHaveLength(1);
  });

  it("uses the Data Center API and plain text description", async () => {
    const result = await action("create_issue").dryRun({
      ...ctx({ configPreview: { authMode: "datacenter", baseUrl: BASE } }),
      config,
    });
    const payload = result.dryRun?.payload as {
      url: string;
      body: { fields: { description: unknown } };
    };
    expect(payload.url).toBe(`${BASE}/rest/api/2/issue`);
    expect(payload.body.fields.description).toBe("Details");
  });

  it("reports a missing connection", async () => {
    const result = await action("create_issue").dryRun({
      ...ctx(),
      config: { ...config, connectionId: "nope" },
    });
    expect(result.ok).toBe(false);
    expect(result.error).toContain("This Jira connection no longer exists.");
  });

  it("reports a connection of another provider and one without base URL", async () => {
    const wrong = await action("create_issue").dryRun({
      ...ctx({ providerId: "x.y" }),
      config,
    });
    expect(wrong.error).toContain("not a Jira connection");
    const noUrl = await action("create_issue").dryRun({
      ...ctx({ configPreview: {} }),
      config,
    });
    expect(noUrl.error).toContain("no base URL");
  });
});

describe("jira.transition_issue dryRun", () => {
  const config = {
    connectionId: "conn-1",
    issueKey: "OPS-1",
    transitionId: "31",
    comment: "done",
  };

  it("reports the transition request", async () => {
    const result = await withNoNetwork(() =>
      action("transition_issue").dryRun({ ...ctx(), config }),
    );
    expect(result.ok).toBe(true);
    const payload = result.dryRun?.payload as {
      url: string;
      headers: Record<string, string>;
      body: { transition: { id: string }; update: unknown };
    };
    expect(payload.url).toBe(`${BASE}/rest/api/3/issue/OPS-1/transitions`);
    expect(payload.body.transition).toEqual({ id: "31" });
    expect(payload.body.update).toBeDefined();
    expect(payload.headers.Authorization).toBe("[redacted]");
  });

  it("takes the key from the upstream issue artifact", async () => {
    const result = await action("transition_issue").dryRun({
      ...ctx({ consumedArtifacts: {
          issue: {
            issueKey: "OPS-7",
            projectKey: "OPS",
            issueUrl: "https://example.atlassian.net/browse/OPS-7",
            id: "10007",
          },
        } }),
      config: { ...config, issueKey: undefined },
    });
    expect(result.ok).toBe(true);
    expect(result.dryRun?.summary).toContain("OPS-7");
  });

  it("reports the missing issue key and missing connection together", async () => {
    const result = await action("transition_issue").dryRun({
      ...ctx(),
      config: { ...config, issueKey: undefined, connectionId: "nope" },
    });
    expect(result.ok).toBe(false);
    expect(result.error).toContain("No issueKey");
    expect(result.error).toContain("This Jira connection no longer exists.");
  });
});

describe("jira.add_comment dryRun", () => {
  const config = { connectionId: "conn-1", issueKey: "OPS-1", body: "hello" };

  it("reports the comment request", async () => {
    const result = await withNoNetwork(() =>
      action("add_comment").dryRun({ ...ctx(), config }),
    );
    expect(result.ok).toBe(true);
    const payload = result.dryRun?.payload as {
      url: string;
      headers: Record<string, string>;
      body: unknown;
    };
    expect(payload.url).toBe(`${BASE}/rest/api/3/issue/OPS-1/comment`);
    expect(JSON.stringify(payload.body)).toContain("hello");
    expect(payload.headers.Authorization).toBe("[redacted]");
  });

  it("reports missing issue key and connection", async () => {
    const result = await action("add_comment").dryRun({
      ...ctx(),
      config: { ...config, issueKey: undefined, connectionId: "nope" },
    });
    expect(result.ok).toBe(false);
    expect(result.error).toContain("No issueKey");
    expect(result.error).toContain("This Jira connection no longer exists.");
  });
});

describe("jira.search_issues dryRun", () => {
  it("shows the JQL and request, makes no call", async () => {
    const result = await withNoNetwork(() =>
      action("search_issues").dryRun({
        ...ctx(),
        config: {
          connectionId: "conn-1",
          projectKey: "OPS",
          labels: "checkstack-sys-1",
        },
      }),
    );
    expect(result.ok).toBe(true);
    const payload = result.dryRun?.payload as {
      jql: string;
      url: string;
      body: { maxResults: number };
      headers: Record<string, string>;
    };
    expect(payload.jql).toContain("OPS");
    expect(payload.url).toBe(`${BASE}/rest/api/3/search/jql`);
    expect(payload.body.maxResults).toBe(25);
    expect(payload.headers.Authorization).toBe("[redacted]");
  });

  it("refuses a filter that rendered empty and reports a missing connection too", async () => {
    const result = await action("search_issues").dryRun({
      ...ctx(),
      config: { connectionId: "nope", projectKey: "OPS", labels: "  " },
    });
    expect(result.ok).toBe(false);
    expect(result.error).toContain('"labels" rendered to an empty value');
    expect(result.error).toContain("This Jira connection no longer exists.");
  });
});
