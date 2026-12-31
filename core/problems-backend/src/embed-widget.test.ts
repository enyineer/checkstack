import { describe, expect, it } from "bun:test";

import type { RpcClient } from "@checkstack/backend-api";
import type { EmbedWidgetRegistration, WidgetExtensionPoint } from "@checkstack/embed-backend-api";

import {
  PROBLEMS_OVERVIEW_CAP,
  PROBLEMS_SYSTEM_ID_CHUNK,
  registerProblemsEmbedWidgets,
} from "./embed-widget";

/** The problems embed widgets carry a mapped tone and a kind label, never a raw enum. */

function widget(id: string): EmbedWidgetRegistration {
  const widgets: EmbedWidgetRegistration[] = [];
  const ext = {
    register: (entry: EmbedWidgetRegistration) => widgets.push(entry),
  } as unknown as WidgetExtensionPoint;
  registerProblemsEmbedWidgets(ext);
  const found = widgets.find((entry) => entry.id === id);
  if (!found) throw new Error(`${id} not registered`);
  return found;
}

const rpc = {
  forPlugin: () => ({
    listProblems: async () => ({
      total: 1,
      problems: [
        {
          title: "Checkout TLS certificate failing",
          kindLabel: "Health check failing",
          severity: "critical",
        },
      ],
    }),
  }),
} as unknown as RpcClient;

describe("problems embed widgets", () => {
  it("maps severity to a tone and keeps only the summary, never the raw enum", async () => {
    const dto = (await widget("problems.openSection").resolve({
      context: { systemIds: ["sys1"], rpcClient: rpc, userClient: rpc, systemNames: new Map(), locale: "en", environment: "production" },
    })) as { open: number; problems: Array<{ title: string; subtitle?: string; tone: string }> };

    expect(dto.open).toBe(1);
    expect(dto.problems[0]?.title).toBe("Checkout TLS certificate failing");
    expect(dto.problems[0]?.subtitle).toBe("Health check failing");
    expect(dto.problems[0]?.tone).toBe("danger");
    expect(JSON.stringify(dto)).not.toContain("critical");
  });

  it.each(["problems.openSection", "problems.openHome", "problems.openOverview"])(
    "%s still loads when a problem has a long title",
    async (id) => {
      const long = {
        forPlugin: () => ({
          listProblems: async () => ({
            total: 1,
            problems: [
              {
                title: "x".repeat(300),
                kindLabel: "y".repeat(300),
                severity: "critical",
                systemId: "sys1",
                openedAt: "2026-01-01T00:00:00Z",
              },
            ],
          }),
        }),
      } as unknown as RpcClient;
      const dto = await widget(id).resolve({
        context: { systemIds: ["sys1"], rpcClient: long, userClient: long, systemNames: new Map([["sys1", "Shop"]]), locale: "en", environment: "production" },
      });
      expect(widget(id).dtoSchema.safeParse(dto).success).toBe(true);
    },
  );

  it("is empty when nothing is linked", async () => {
    const empty = { forPlugin: () => ({}) } as unknown as RpcClient;
    const dto = (await widget("problems.openHome").resolve({
      context: { systemIds: [], rpcClient: empty, userClient: empty, systemNames: new Map(), locale: "en", environment: "production" },
    })) as { open: number; problems: unknown[] };
    expect(dto).toEqual({ open: 0, problems: [] });
  });
});

describe("problems.openOverview (instance scope)", () => {
  const overview = widget("problems.openOverview");
  const ctx = (systemIds: string[], rpcClient: RpcClient) => ({
    context: { systemIds, rpcClient, userClient: rpcClient, systemNames: new Map(), locale: "en", environment: "production" },
  });

  function recordingRpc() {
    const calls: Array<{ systemIds: string[]; limit: number; offset: number }> = [];
    const client = {
      forPlugin: () => ({
        listProblems: async (input: { systemIds: string[]; limit: number; offset: number; withoutSystem?: boolean }) => {
          // The instance-level (no system) read is covered by its own tests below.
          if (input.withoutSystem) return { total: 0, problems: [] };
          calls.push(input);
          return {
            total: input.systemIds.length,
            problems: input.systemIds.slice(0, 2).map((id, index) => ({
              title: `Problem ${id}`,
              kindLabel: "Health check failing",
              severity: index === 0 ? "critical" : "warning",
              openedAt: new Date(2026, 0, 1 + Number(id.replace("s", "")) % 20),
              href: `/problems/${id}`,
            })),
          };
        },
      }),
    } as unknown as RpcClient;
    return { client, calls };
  }

  it("is declared instance scope on the home surface", () => {
    expect(overview.scope).toBe("instance");
    expect(overview.surface).toBe("home");
  });

  it("is empty and makes no call without systems", async () => {
    const { client, calls } = recordingRpc();
    expect(await overview.resolve(ctx([], client))).toEqual({ open: 0, problems: [] });
    expect(calls).toHaveLength(0);
  });

  it("only ever queries the given systemIds and uses human severity words", async () => {
    const { client, calls } = recordingRpc();
    const dto = (await overview.resolve(ctx(["s1", "s2"], client))) as {
      open: number;
      problems: Array<{ badge: string; tone: string }>;
    };
    expect(calls).toEqual([{ systemIds: ["s1", "s2"], limit: PROBLEMS_OVERVIEW_CAP, offset: 0 }]);
    expect(dto.problems.map((p) => p.badge).sort()).toEqual(["Critical", "Warning"]);
    expect(overview.dtoSchema.safeParse(dto).success).toBe(true);
    expect(JSON.stringify(dto)).not.toContain('"critical"');
  });

  it("chunks big id lists, never one call per system, and caps the rows", async () => {
    const { client, calls } = recordingRpc();
    const ids = Array.from({ length: PROBLEMS_SYSTEM_ID_CHUNK * 2 + 1 }, (_, i) => `s${i}`);
    const dto = (await overview.resolve(ctx(ids, client))) as { open: number; problems: unknown[] };
    expect(calls).toHaveLength(3);
    expect(calls.every((call) => call.systemIds.length <= PROBLEMS_SYSTEM_ID_CHUNK)).toBe(true);
    expect(dto.open).toBe(ids.length);
    expect(dto.problems.length).toBeLessThanOrEqual(PROBLEMS_OVERVIEW_CAP);
    expect(overview.isTruncated?.(dto)).toBe(true);
  });
});

describe("problems.openOverview: systems, instance-level problems and environment", () => {
  const overview = widget("problems.openOverview");
  const problem = (id: string, systemId: string | null, day: number) => ({
    title: `Problem ${id}`,
    kindLabel: "Health check failing",
    severity: "warning",
    systemId,
    openedAt: new Date(2026, 0, day),
    href: `/problems/${id}`,
  });
  function fake(rows: { bySystem: ReturnType<typeof problem>[]; platform: ReturnType<typeof problem>[] }) {
    const calls: Array<Record<string, unknown>> = [];
    const client = {
      forPlugin: () => ({
        listProblems: async (input: Record<string, unknown>) => {
          calls.push(input);
          const list = input.withoutSystem ? rows.platform : rows.bySystem;
          return { total: list.length, problems: list };
        },
      }),
    } as unknown as RpcClient;
    return { client, calls };
  }
  const run = (client: RpcClient, extra: Record<string, unknown> = {}, service: RpcClient = client) =>
    overview.resolve({
      context: {
        systemIds: ["s1"],
        rpcClient: service,
        userClient: client,
        systemNames: new Map([["s1", "Checkout"], ["secret", "Secret"]]),
        locale: "en", environment: "production",
        ...extra,
      },
    }) as Promise<{ open: number; problems: Array<{ title: string; systems: string[] }> }>;

  it("names the readable system of each problem, and never a system outside the given ids", async () => {
    const { client } = fake({
      bySystem: [problem("a", "s1", 2), problem("b", "secret", 3)],
      platform: [],
    });
    const dto = await run(client);
    expect(dto.problems.find((p) => p.title === "Problem a")?.systems).toEqual(["Checkout"]);
    expect(dto.problems.find((p) => p.title === "Problem b")?.systems).toEqual([]);
    expect(JSON.stringify(dto)).not.toContain("Secret");
    expect(overview.dtoSchema.safeParse(dto).success).toBe(true);
  });

  it("lists instance-level problems (no system) in the whole-instance view, with systems [] and a consistent count", async () => {
    const { client, calls } = fake({
      bySystem: [problem("a", "s1", 2)],
      platform: [problem("sat", null, 5)],
    });
    const dto = await run(client);
    expect(calls.some((call) => call.withoutSystem === true)).toBe(true);
    expect(dto.open).toBe(2);
    expect(dto.problems.map((p) => p.title)).toEqual(["Problem sat", "Problem a"]);
    expect(dto.problems[0]?.systems).toEqual([]);
    expect(dto.open).toBe(dto.problems.length);
  });

  it("shows instance-level problems with no systems at all (a viewer who holds no system grant)", async () => {
    const { client } = fake({ bySystem: [], platform: [problem("sat", null, 5)] });
    const dto = await run(client, { systemIds: [] });
    expect(dto.problems.map((p) => p.title)).toEqual(["Problem sat"]);
  });

  it("leaves instance-level problems out of a group, mine or environment slice", async () => {
    for (const extra of [{ filter: { groupId: "g" } }, { filter: { mineOnly: true } }, { environmentId: "env-1" }]) {
      const { client, calls } = fake({ bySystem: [problem("a", "s1", 2)], platform: [problem("sat", null, 5)] });
      const dto = await run(client, extra);
      expect(calls.every((call) => call.withoutSystem !== true)).toBe(true);
      expect(dto.problems.map((p) => p.title)).toEqual(["Problem a"]);
    }
  });

  it("sends the environment the platform resolved to the problems read, and none otherwise", async () => {
    const withEnv = fake({ bySystem: [], platform: [] });
    await run(withEnv.client, { environmentId: "env-1" });
    expect(withEnv.calls[0]).toMatchObject({ environmentId: "env-1" });
    const without = fake({ bySystem: [], platform: [] });
    await run(without.client);
    expect(without.calls[0]).not.toHaveProperty("environmentId");
  });

  it("reads through the viewer's client: the per-kind gate drops problems the service client would list", async () => {
    const service = fake({ bySystem: [problem("a", "s1", 2), problem("kindgated", "s1", 3)], platform: [problem("platform-gated", null, 4)] });
    const viewer = fake({ bySystem: [problem("a", "s1", 2)], platform: [] });
    const dto = await run(viewer.client, {}, service.client);
    expect(dto.problems.map((p) => p.title)).toEqual(["Problem a"]);
    expect(service.calls).toHaveLength(0);
  });

  it("denies a viewer the problems plugin denies, instead of showing none", async () => {
    const denied = {
      forPlugin: () => ({
        listProblems: async () => {
          throw new Error("FORBIDDEN");
        },
      }),
    } as unknown as RpcClient;
    await expect(run(denied)).rejects.toThrow("FORBIDDEN");
  });

  it("asserts the dtoSchema on a big chunked, capped result", async () => {
    const { client } = fake({
      bySystem: Array.from({ length: PROBLEMS_OVERVIEW_CAP + 5 }, (_, i) => problem(String(i), "s1", 1 + (i % 25))),
      platform: [],
    });
    const dto = await run(client);
    expect(dto.problems.length).toBeLessThanOrEqual(PROBLEMS_OVERVIEW_CAP);
    expect(overview.dtoSchema.safeParse(dto).success).toBe(true);
    expect(overview.isTruncated?.(dto as never)).toBe(true);
  });
});
