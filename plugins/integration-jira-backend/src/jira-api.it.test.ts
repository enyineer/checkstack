/**
 * Contract tests: the Jira client, the automation actions and the issue
 * lifecycle poller against an in-process stub of the Jira REST API.
 *
 * Jira Cloud is SaaS-only, so the stub (`startTestHttpServer`) replicates the
 * documented request/response shapes. The connection `baseUrl` is
 * user-configurable, so no production seam is needed.
 */
import { afterAll, afterEach, beforeAll, describe, expect, it } from "bun:test";
import {
  createMockLogger,
  createMockRpcClient,
  describeItInProcess,
  startTestHttpServer,
  type TestHttpServer,
} from "@checkstack/test-utils-backend";
import type { Logger, ServiceRef } from "@checkstack/backend-api";
import { connectionStoreRef, type ConnectionStore } from "@checkstack/integration-backend-api";

import { createJiraActions } from "./automations";
import { createJiraClient } from "./jira-client";
import { pollWatch } from "./lifecycle/poller";
import { createFakeStore, rawIssue, snapshot } from "./lifecycle/test-fixtures";
import type { IssueChangedPayload } from "./lifecycle/triggers";

const logger = createMockLogger() as Logger;

const json = (body: unknown, status = 200, headers: Record<string, string> = {}) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json", ...headers },
  });

const cloudAuth = `Basic ${Buffer.from("ops@example.com:cloud-token").toString("base64")}`;

describeItInProcess("integration-jira: Jira REST contract (stub)", () => {
  let jira: TestHttpServer;

  beforeAll(() => {
    jira = startTestHttpServer();
  });
  afterAll(async () => {
    await jira.stop();
  });
  afterEach(() => {
    jira.clear();
    jira.setHandler(() => new Response("ok"));
  });

  const cloudClient = () =>
    createJiraClient({
      authMode: "cloud",
      baseUrl: `${jira.url}/`,
      email: "ops@example.com",
      apiToken: "cloud-token",
      logger,
    });
  const datacenterClient = () =>
    createJiraClient({
      authMode: "datacenter",
      baseUrl: jira.url,
      apiToken: "pat-token",
      logger,
    });

  function makeCtx({ authMode }: { authMode: "cloud" | "datacenter" }) {
    const connection = {
      id: "conn-1",
      providerId: "jira",
      name: "Stub Jira",
      config: {
        authMode,
        baseUrl: jira.url,
        email: "ops@example.com",
        apiToken: authMode === "cloud" ? "cloud-token" : "pat-token",
      },
      createdAt: new Date(),
      updatedAt: new Date(),
    };
    const store = {
      getConnectionForProvider: async () => connection,
    } as unknown as ConnectionStore;
    return {
      runId: "run-1",
      automationId: "auto-1",
      contextKey: null,
      logger,
      getService: async <T,>(ref: ServiceRef<T>): Promise<T> => {
        if (ref.id === connectionStoreRef.id) return store as unknown as T;
        throw new Error(`unstubbed service ${ref.id}`);
      },
      rpcClient: createMockRpcClient(),
      consumedArtifacts: {},
    };
  }
  const action = (id: string) => {
    const found = createJiraActions().find((a) => a.id === id);
    if (!found) throw new Error(`no action ${id}`);
    return found;
  };

  describe("connection test", () => {
    it("GETs /rest/api/3/myself with Basic email:token auth (cloud)", async () => {
      jira.setHandler(() => json({ accountId: "abc" }));
      expect(await cloudClient().testConnection()).toEqual({
        ok: true,
        message: "Connected to Jira.",
      });
      const req = jira.requests[0]!;
      expect(req.method).toBe("GET");
      expect(req.path).toBe("/rest/api/3/myself");
      expect(req.headers.authorization).toBe(cloudAuth);
      expect(req.headers.accept).toBe("application/json");
    });

    it("GETs /rest/api/2/myself with a Bearer PAT (data center)", async () => {
      jira.setHandler(() => json({ name: "svc" }));
      expect((await datacenterClient().testConnection()).ok).toBe(true);
      expect(jira.requests[0]!.path).toBe("/rest/api/2/myself");
      expect(jira.requests[0]!.headers.authorization).toBe("Bearer pat-token");
    });

    it("surfaces the status and Jira error body when credentials are rejected", async () => {
      jira.setHandler(() => json({ errorMessages: ["You are not authenticated"] }, 401));
      const result = await cloudClient().testConnection();
      expect(result.ok).toBe(false);
      expect(result.message).toContain("401");
      expect(result.message).toContain("You are not authenticated");
    });
  });

  describe("jira.create_issue", () => {
    it("POSTs /rest/api/3/issue with ADF description and priority, returns the issue artifact", async () => {
      jira.setHandler(() => json({ id: "10042", key: "OPS-42", self: `${jira.url}/rest/api/3/issue/10042` }, 201));
      const result = await action("create_issue").execute({
        ...makeCtx({ authMode: "cloud" }),
        config: {
          connectionId: "conn-1",
          projectKey: "OPS",
          issueTypeId: "10001",
          summary: "Checkout is down",
          description: "p95 above 5s",
          priorityId: "2",
        } as never,
      });
      expect(result.success).toBe(true);
      expect(result.externalId).toBe("OPS-42");
      expect(result.artifact).toEqual({
        issueKey: "OPS-42",
        projectKey: "OPS",
        issueUrl: `${jira.url}/browse/OPS-42`,
        id: "10042",
      });
      const req = jira.requests[0]!;
      expect(req.method).toBe("POST");
      expect(req.path).toBe("/rest/api/3/issue");
      expect(req.headers.authorization).toBe(cloudAuth);
      expect(req.headers["content-type"]).toBe("application/json");
      expect(req.json).toEqual({
        fields: {
          project: { key: "OPS" },
          issuetype: { id: "10001" },
          summary: "Checkout is down",
          description: {
            type: "doc",
            version: 1,
            content: [{ type: "paragraph", content: [{ type: "text", text: "p95 above 5s" }] }],
          },
          priority: { id: "2" },
        },
      });
    });

    it("sends plain-text description to /rest/api/2/issue on data center", async () => {
      jira.setHandler(() => json({ id: "7", key: "DC-7", self: "x" }, 201));
      const result = await action("create_issue").execute({
        ...makeCtx({ authMode: "datacenter" }),
        config: {
          connectionId: "conn-1",
          projectKey: "DC",
          issueTypeId: "3",
          summary: "s",
          description: "plain",
        } as never,
      });
      expect(result.success).toBe(true);
      const req = jira.requests[0]!;
      expect(req.path).toBe("/rest/api/2/issue");
      expect(req.headers.authorization).toBe("Bearer pat-token");
      expect((req.json as { fields: { description: unknown } }).fields.description).toBe("plain");
    });

    it("coerces additional field mappings using the live createmeta field schema", async () => {
      jira.setHandler((request) => {
        const url = new URL(request.url);
        if (request.method === "GET" && url.pathname === "/rest/api/3/issue/createmeta/OPS/issuetypes/10001") {
          return json({
            fields: [
              {
                fieldId: "labels",
                name: "Labels",
                required: false,
                schema: { type: "array", items: "string", system: "labels" },
                operations: ["add", "set"],
              },
            ],
          });
        }
        return json({ id: "1", key: "OPS-1", self: "x" }, 201);
      });
      const result = await action("create_issue").execute({
        ...makeCtx({ authMode: "cloud" }),
        config: {
          connectionId: "conn-1",
          projectKey: "OPS",
          issueTypeId: "10001",
          summary: "s",
          fieldMappings: [{ fieldKey: "labels", value: '["checkstack","sys-1"]' }],
        } as never,
      });
      expect(result.success).toBe(true);
      expect(jira.requests[0]!.method).toBe("GET");
      const create = jira.requests.find((r) => r.method === "POST")!;
      expect(create.path).toBe("/rest/api/3/issue");
      expect((create.json as { fields: { labels: unknown } }).fields.labels).toEqual(["checkstack", "sys-1"]);
    });

    it("maps HTTP 429 to a retryable rate-limit failure", async () => {
      jira.setHandler(() => json({ errorMessages: ["Rate limit exceeded"] }, 429, { "Retry-After": "30" }));
      const result = await action("create_issue").execute({
        ...makeCtx({ authMode: "cloud" }),
        config: { connectionId: "conn-1", projectKey: "OPS", issueTypeId: "1", summary: "s" } as never,
      });
      expect(result.success).toBe(false);
      expect(result.error).toContain("Rate limited by Jira");
      expect(result.retryAfterMs).toBe(60_000);
    });

    it("surfaces Jira's validation error body", async () => {
      jira.setHandler(() => json({ errors: { summary: "You must specify a summary of the issue." } }, 400));
      const result = await action("create_issue").execute({
        ...makeCtx({ authMode: "cloud" }),
        config: { connectionId: "conn-1", projectKey: "OPS", issueTypeId: "1", summary: "s" } as never,
      });
      expect(result.success).toBe(false);
      expect(result.error).toContain("400");
      expect(result.error).toContain("You must specify a summary");
    });
  });

  describe("jira.transition_issue", () => {
    const issueState = { statusId: "3" };
    const transitionHandler = (request: Request) => {
      const url = new URL(request.url);
      if (url.pathname === "/rest/api/3/issue/OPS-1/transitions" && request.method === "GET") {
        return json({
          transitions: [
            { id: "31", name: "Resolve", to: { id: "10001", name: "Done" } },
            { id: "21", name: "Start", to: { id: "3", name: "In Progress" } },
          ],
        });
      }
      if (url.pathname === "/rest/api/3/issue/OPS-1" && request.method === "GET") {
        const done = issueState.statusId === "10001";
        return json({
          fields: {
            status: done
              ? { id: "10001", name: "Done", statusCategory: { key: "done" } }
              : { id: "3", name: "In Progress", statusCategory: { key: "indeterminate" } },
          },
        });
      }
      if (url.pathname === "/rest/api/3/issue/OPS-1/transitions" && request.method === "POST") {
        issueState.statusId = "10001";
        return new Response(null, { status: 204 });
      }
      return new Response("not found", { status: 404 });
    };

    it("lists transitions, POSTs the transition with an ADF comment (204), then reads the new status", async () => {
      issueState.statusId = "3";
      jira.setHandler(transitionHandler);
      const result = await action("transition_issue").execute({
        ...makeCtx({ authMode: "cloud" }),
        config: { connectionId: "conn-1", issueKey: "OPS-1", transitionId: "31", comment: "Fixed in 1.2" } as never,
      });
      expect(result.success).toBe(true);
      expect((result.artifact as { status?: string }).status).toBe("Done");
      const post = jira.requests.find((r) => r.method === "POST")!;
      expect(post.path).toBe("/rest/api/3/issue/OPS-1/transitions");
      expect(post.headers.authorization).toBe(cloudAuth);
      expect(post.json).toEqual({
        transition: { id: "31" },
        update: {
          comment: [
            {
              add: {
                body: {
                  type: "doc",
                  version: 1,
                  content: [{ type: "paragraph", content: [{ type: "text", text: "Fixed in 1.2" }] }],
                },
              },
            },
          ],
        },
      });
      expect(jira.requests.some((r) => r.path === "/rest/api/3/issue/OPS-1?fields=status")).toBe(true);
    });

    it("is idempotent: no POST when the issue is already in the destination status", async () => {
      issueState.statusId = "10001";
      jira.setHandler(transitionHandler);
      const result = await action("transition_issue").execute({
        ...makeCtx({ authMode: "cloud" }),
        config: { connectionId: "conn-1", issueKey: "OPS-1", transitionId: "31" } as never,
      });
      expect(result.success).toBe(true);
      expect(jira.requests.filter((r) => r.method === "POST")).toHaveLength(0);
    });

    it("fails when the transition is not available from the current status", async () => {
      issueState.statusId = "3";
      jira.setHandler(transitionHandler);
      const result = await action("transition_issue").execute({
        ...makeCtx({ authMode: "cloud" }),
        config: { connectionId: "conn-1", issueKey: "OPS-1", transitionId: "99" } as never,
      });
      expect(result.success).toBe(false);
      expect(result.error).toContain("Transition 99 is not available on OPS-1");
      expect(jira.requests.filter((r) => r.method === "POST")).toHaveLength(0);
    });

    it("surfaces a 400 from the transition POST", async () => {
      issueState.statusId = "3";
      jira.setHandler((request) =>
        request.method === "POST" ? json({ errorMessages: ["Field 'resolution' is required"] }, 400) : transitionHandler(request),
      );
      const result = await action("transition_issue").execute({
        ...makeCtx({ authMode: "cloud" }),
        config: { connectionId: "conn-1", issueKey: "OPS-1", transitionId: "31" } as never,
      });
      expect(result.success).toBe(false);
      expect(result.error).toContain("Field 'resolution' is required");
    });
  });

  describe("jira.add_comment", () => {
    it("POSTs an ADF body to /issue/{key}/comment and returns the comment id", async () => {
      jira.setHandler(() => json({ id: "10500" }, 201));
      const result = await action("add_comment").execute({
        ...makeCtx({ authMode: "cloud" }),
        config: { connectionId: "conn-1", issueKey: "OPS-9", body: "Recovered" } as never,
      });
      expect(result).toMatchObject({ success: true, externalId: "10500" });
      const req = jira.requests[0]!;
      expect(req.method).toBe("POST");
      expect(req.path).toBe("/rest/api/3/issue/OPS-9/comment");
      expect(req.json).toEqual({
        body: { type: "doc", version: 1, content: [{ type: "paragraph", content: [{ type: "text", text: "Recovered" }] }] },
      });
    });

    it("reports a 404 for an unknown issue", async () => {
      jira.setHandler(() => json({ errorMessages: ["Issue Does Not Exist"] }, 404));
      const result = await action("add_comment").execute({
        ...makeCtx({ authMode: "cloud" }),
        config: { connectionId: "conn-1", issueKey: "OPS-404", body: "x" } as never,
      });
      expect(result.success).toBe(false);
      expect(result.error).toContain("Issue Does Not Exist");
    });
  });

  describe("jira.search_issues", () => {
    it("uses POST /search/jql on cloud and builds JQL from the structured filters", async () => {
      jira.setHandler(() =>
        json({ issues: [{ key: "OPS-5", fields: { summary: "Disk full", status: { name: "Open" } } }], isLast: true }),
      );
      const result = await action("search_issues").execute({
        ...makeCtx({ authMode: "cloud" }),
        config: { connectionId: "conn-1", projectKey: "OPS", labels: "checkstack-sys-1" } as never,
      });
      expect(result.success).toBe(true);
      expect(result.artifact).toMatchObject({ found: true, count: 1, firstIssueKey: "OPS-5" });
      const req = jira.requests[0]!;
      expect(req.method).toBe("POST");
      expect(req.path).toBe("/rest/api/3/search/jql");
      expect(req.json).toEqual({
        jql: 'project = "OPS" AND labels = "checkstack-sys-1" ORDER BY created DESC',
        maxResults: 25,
        fields: ["summary", "status"],
      });
    });

    it("uses the legacy /search endpoint on data center and honours `total`", async () => {
      jira.setHandler(() => json({ total: 7, issues: [{ key: "DC-1", fields: {} }] }));
      const result = await action("search_issues").execute({
        ...makeCtx({ authMode: "datacenter" }),
        config: { connectionId: "conn-1", jql: "status = Open" } as never,
      });
      expect(result.artifact).toMatchObject({ found: true, count: 7 });
      expect(jira.requests[0]!.path).toBe("/rest/api/2/search");
    });

    it("maps 429 to a retryable failure and reports other errors", async () => {
      jira.setHandler(() => json({}, 429));
      const limited = await action("search_issues").execute({
        ...makeCtx({ authMode: "cloud" }),
        config: { connectionId: "conn-1", jql: "x = y" } as never,
      });
      expect(limited.retryAfterMs).toBe(60_000);
      jira.setHandler(() => json({ errorMessages: ["bad jql"] }, 400));
      const bad = await action("search_issues").execute({
        ...makeCtx({ authMode: "cloud" }),
        config: { connectionId: "conn-1", jql: "x = y" } as never,
      });
      expect(bad.success).toBe(false);
      expect(bad.error).toContain("bad jql");
    });
  });

  describe("issue lifecycle poller (real client against the stub)", () => {
    it("baselines silently, then emits updated on a status change and deleted when bulkfetch drops the issue", async () => {
      const store = createFakeStore();
      const emitted: IssueChangedPayload[] = [];
      const open = snapshot({ issueId: "10001", issueKey: "OPS-1", status: "To Do", updatedAt: "2026-12-01T10:00:00.000Z" });
      let world = [open];
      jira.setHandler(async (request) => {
        const url = new URL(request.url);
        if (url.pathname === "/rest/api/3/search/jql") {
          return json({ issues: world.map((s) => rawIssue(s)), isLast: true });
        }
        if (url.pathname === "/rest/api/3/issue/bulkfetch") {
          const body = (await request.clone().json()) as { issueIdsOrKeys: string[] };
          return json({
            issues: world.filter((s) => body.issueIdsOrKeys.includes(s.issueId)).map((s) => rawIssue(s)),
            issueErrors: [],
          });
        }
        return new Response("nope", { status: 404 });
      });
      const watch = { connectionId: "conn-1", projectKey: "OPS" };
      const poll = (now: Date) =>
        pollWatch({
          watch,
          client: cloudClient(),
          store,
          baseUrl: jira.url,
          emit: async (p) => {
            emitted.push(p);
          },
          now,
          logger,
        });

      const t0 = new Date("2026-12-01T12:00:00.000Z");
      expect(await poll(t0)).toMatchObject({ mode: "baseline", processed: 1, emitted: 0 });
      const search = jira.requests.find((r) => r.path === "/rest/api/3/search/jql")!;
      expect(search.headers.authorization).toBe(cloudAuth);
      expect((search.json as { jql: string }).jql).toBe('project = "OPS" AND updated >= -90d ORDER BY updated ASC');
      expect((search.json as { fields: string[] }).fields).toContain("status");

      world = [{ ...open, status: "Done", statusCategory: "done", updatedAt: "2026-12-01T12:03:00.000Z" }];
      const t1 = new Date("2026-12-01T12:05:00.000Z");
      expect(await poll(t1)).toMatchObject({ mode: "incremental", emitted: 1 });
      expect(emitted[0]).toMatchObject({
        event: "updated",
        issueKey: "OPS-1",
        status: "Done",
        issueUrl: `${jira.url}/browse/OPS-1`,
      });

      world = [];
      const t2 = new Date(t1.getTime() + 11 * 60_000);
      expect(await poll(t2)).toMatchObject({ deleted: 1 });
      expect(emitted.at(-1)).toMatchObject({ event: "deleted", issueKey: "OPS-1" });
      const bulk = jira.requests.find((r) => r.path === "/rest/api/3/issue/bulkfetch")!;
      expect(bulk.method).toBe("POST");
      expect((bulk.json as { issueIdsOrKeys: string[] }).issueIdsOrKeys).toEqual(["10001"]);
    });
  });
});
