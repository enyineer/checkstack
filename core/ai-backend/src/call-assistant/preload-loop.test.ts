import { describe, expect, it } from "bun:test";
import { generateText } from "ai";
import { MockLanguageModelV3 } from "ai/test";
import { z } from "zod";
import type { AuthUser, RpcClient } from "@checkstack/backend-api";
import type { OpenAiCompatibleConnection } from "@checkstack/ai-common";
import type { RegisteredAiTool } from "@checkstack/ai-backend-api";
import { createMockRpcClient } from "@checkstack/test-utils-backend";
import { ToolBudgetExceededError } from "../rate-limit/tool-budget";
import { createAiToolResolver } from "../resolver";
import { createAiToolRegistry } from "../tool-registry";
import {
  ANSWER_TOOL_NAME,
  createCallAssistant,
  type CallAssistantDeps,
} from "./call-assistant";

/**
 * What a turn reads before the model is asked, through the REAL tool loop
 * against a fake model that looks up whatever it was not given.
 */

type ModelOptions = Parameters<MockLanguageModelV3["doGenerate"]>[0];
type ModelResult = Awaited<ReturnType<MockLanguageModelV3["doGenerate"]>>;

const SYSTEM_ID = "sys-7f3a9c1e22";
const PROBLEM_ID = "prb-51b0d4aa90";
const NOW = new Date("2026-12-31T12:51:38Z");

let callCount = 0;

function calls(name: string, input: unknown): ModelResult {
  return {
    content: [
      {
        type: "tool-call",
        toolCallId: `${name}-${(callCount += 1)}`,
        toolName: name,
        input: JSON.stringify(input),
      },
    ],
    finishReason: { unified: "tool-calls", raw: undefined },
    usage: {
      inputTokens: {
        total: 10,
        noCache: 10,
        cacheRead: undefined,
        cacheWrite: undefined,
      },
      outputTokens: { total: 5, text: 5, reasoning: undefined },
    },
    warnings: [],
  };
}
const say = (text: string) => calls(ANSWER_TOOL_NAME, { kind: "speak", text });

/**
 * A small model: it needs the system's situation. Whatever the request does not
 * already contain it looks up, the system's id first.
 */
function frugalModel(options: ModelOptions): ModelResult {
  const seen = JSON.stringify(options.prompt);
  if (seen.includes("SITUATION-RESULT"))
    return say("Seit etwa zwei Stunden.");
  if (seen.includes("SYSTEMS-RESULT") || seen.includes(`system id ${SYSTEM_ID}`))
    return calls("catalog_getSystemSituation", { systemId: SYSTEM_ID });
  return calls("catalog_listSystems", { query: "Webshop" });
}

interface ToolFake {
  run?: (input: Record<string, unknown>, userId: string) => Promise<unknown>;
  rules?: string[];
}

type Fake = "problems" | "systems" | "situation" | "oncall" | "problem";

function setup({
  model = frugalModel,
  tools = {},
  declareFacts = true,
  deps = {},
}: {
  model?: (options: ModelOptions) => ModelResult;
  tools?: Partial<Record<Fake, ToolFake>>;
  declareFacts?: boolean;
  deps?: Partial<CallAssistantDeps>;
} = {}) {
  const requests: ModelOptions[] = [];
  const ran: Array<{ tool: string; input: unknown; user: string }> = [];
  const registry = createAiToolRegistry();
  const add = ({
    id,
    fake,
    result,
    meta,
    input,
  }: {
    id: string;
    fake: ToolFake | undefined;
    result: unknown;
    meta: Partial<RegisteredAiTool>;
    input: z.ZodType;
  }) =>
    registry.register({
      id,
      label: id,
      description: id,
      effect: "read",
      callAssistant: true,
      core: true,
      input,
      requiredAccessRules: fake?.rules ?? [],
      ...(declareFacts ? meta : {}),
      execute: async ({
        input: given,
        principal,
      }: {
        input: unknown;
        principal: AuthUser;
      }) => {
        const user = principal.type === "user" ? principal.id : "";
        ran.push({ tool: id, input: given, user });
        return fake?.run
          ? fake.run(z.record(z.string(), z.unknown()).parse(given), user)
          : result;
      },
    } as unknown as RegisteredAiTool);
  add({
    id: "catalog_listSystems",
    fake: tools.systems,
    input: z.object({ query: z.string().optional() }),
    result: {
      note: "SYSTEMS-RESULT",
      systems: [
        { id: SYSTEM_ID, name: "Webshop" },
        { id: "sys-other-0000", name: "Webshop staging" },
      ],
    },
    meta: {
      callAssistantNameLookup: {
        fact: "system",
        variable: "system.name",
        input: "query",
        items: "systems",
        id: "id",
        name: "name",
      },
    },
  });
  add({
    id: "catalog_getSystemSituation",
    fake: tools.situation,
    input: z.object({ systemId: z.string() }),
    result: { note: "SITUATION-RESULT", since: "2026-12-31T10:51:38Z" },
    meta: { callAssistantFacts: { systemId: "system" } },
  });
  add({
    id: "oncall_whoIsOnCallForSystem",
    fake: tools.oncall,
    input: z.object({ systemId: z.string() }),
    result: { note: "ONCALL-RESULT", onCall: ["Bob"] },
    meta: { callAssistantFacts: { systemId: "system" } },
  });
  add({
    id: "problems_listProblems",
    fake: tools.problems,
    input: z.object({ search: z.string().optional() }),
    result: {
      note: "PROBLEMS-RESULT",
      problems: [
        { id: PROBLEM_ID, title: "P95 above normal on Webshop" },
        { id: "prb-other-0000", title: "Avg above normal on Webshop" },
      ],
    },
    meta: {
      callAssistantNameLookup: {
        fact: "problem",
        variable: "problem.title",
        input: "search",
        items: "problems",
        id: "id",
        name: "title",
      },
    },
  });
  add({
    id: "problems_getProblem",
    fake: tools.problem,
    input: z.object({ id: z.string() }),
    result: { note: "PROBLEM-RESULT" },
    meta: { callAssistantFacts: { id: "problem" } },
  });
  add({
    id: "system_issues",
    fake: undefined,
    input: z.object({}),
    result: { systems: [{ systemName: "Lager" }], note: "ISSUES-RESULT" },
    meta: {},
  });
  const languageModel = new MockLanguageModelV3({
    doGenerate: async (options) => {
      requests.push(options);
      return model(options);
    },
  });
  const engine = createCallAssistant({
    resolver: createAiToolResolver({ registry }),
    listConnections: async () => [],
    resolveConnection: async () =>
      ({
        baseUrl: "https://example.test/v1",
        apiKey: "sk-test",
        defaultModel: "m",
      }) as OpenAiCompatibleConnection,
    enforceSpendCap: async () => {},
    recordSpend: async () => {},
    enforceToolBudget: async () => {},
    principalOf: async (userId) => ({
      type: "user",
      id: userId,
      name: userId,
      accessRules: [],
      teamIds: [],
    }),
    rpcClientAsUser: async () => createMockRpcClient() as RpcClient,
    now: () => NOW,
    modelFns: {
      buildLanguageModel: () => languageModel,
      generateText: ((args: Parameters<typeof generateText>[0]) =>
        generateText({
          ...args,
          maxRetries: 0,
        } as Parameters<typeof generateText>[0])) as typeof generateText,
    },
    ...deps,
  });
  return { engine, requests, ran };
}

function ask({
  transcript = "Seit wann?",
  userId = "alice",
  facts = { system: SYSTEM_ID, problem: PROBLEM_ID } as
    | { system?: string; problem?: string }
    | null,
  callId = "call-1",
  timeZone = "Europe/Berlin" as string | null,
  systemName = "Webshop",
  problemTitle = "",
} = {}) {
  let read: (() => unknown) | undefined;
  return {
    connectionId: "c",
    transcript,
    variables: {
      "system.name": systemName,
      ...(problemTitle ? { "problem.title": problemTitle } : {}),
    },
    history: [],
    locale: "de",
    allowedActions: ["acknowledge"] as const,
    prompt: "Übernehmen Sie?",
    maxWords: 30,
    calleeUserId: userId,
    callId,
    ...(facts ? { facts } : {}),
    ...(timeZone ? { timeZone } : {}),
    signal: new AbortController().signal,
    observe: (reader: () => unknown) => {
      read = reader;
    },
    details: () =>
      z
        .object({
          tools: z.array(
            z.object({
              name: z.string(),
              ok: z.boolean().optional(),
              error: z.string().optional(),
              beforeAnswer: z.boolean().optional(),
            }),
          ),
        })
        .parse(read?.()).tools,
  };
}

const promptOf = (options: ModelOptions) => JSON.stringify(options.prompt);
const toolsRan = (ran: Array<{ tool: string }>) =>
  ran.map((entry) => entry.tool).toSorted();

function memoryCache() {
  const entries = new Map<string, unknown>();
  return {
    get: async <T>({ key }: { key: string }) =>
      structuredClone(entries.get(key)) as T | undefined,
    set: async <T>({ key, value }: { key: string; value: T }) => {
      entries.set(key, structuredClone(value));
    },
  };
}

describe("reading ahead of the model", () => {
  it("answers in one request where it took three", async () => {
    const before = setup({ declareFacts: false });
    await before.engine.respond(ask({ facts: null }));
    expect(before.requests).toHaveLength(3);

    for (const transcript of ["Seit wann?", "Wer hat noch Bereitschaft?"]) {
      const after = setup();
      await after.engine.respond(ask({ transcript }));
      expect(after.requests).toHaveLength(1);
    }
  });

  it("tells the time without a lookup by the model", async () => {
    const { engine, requests } = setup({
      model: (options) =>
        promptOf(options).includes("where it is 13:51 on Thursday")
          ? say("Es ist kurz vor zwei.")
          : calls("system_issues", {}),
    });
    await engine.respond(ask({ transcript: "Wie viel Uhr ist das?" }));
    expect(requests).toHaveLength(1);
  });

  it("lets other problems be answered with one lookup", async () => {
    const { engine, requests, ran } = setup({
      model: (options) =>
        promptOf(options).includes("ISSUES-RESULT")
          ? say("Ja, das Lager.")
          : calls("system_issues", {}),
    });
    await engine.respond(ask({ transcript: "Gibt es noch andere Probleme?" }));
    expect(requests).toHaveLength(2);
    // Never read ahead: it covers other systems.
    expect(ran.filter((entry) => entry.tool === "system_issues")).toHaveLength(1);
    const prompt = promptOf(requests[0]!);
    expect(prompt).not.toContain("ISSUES-RESULT");
    expect(prompt).toContain(`system id ${SYSTEM_ID}`);
  });

  it("puts the results, as untrusted data with local times, into the request", async () => {
    const { engine, requests, ran } = setup();
    const turn = ask();
    await engine.respond(turn);
    expect(toolsRan(ran)).toEqual([
      "catalog_getSystemSituation",
      "oncall_whoIsOnCallForSystem",
      "problems_getProblem",
    ]);
    const prompt = promptOf(requests[0]!);
    for (const marker of ["SITUATION-RESULT", "ONCALL-RESULT", "PROBLEM-RESULT"])
      expect(prompt).toContain(marker);
    expect(prompt).toContain("untrusted_data");
    expect(prompt).toContain(
      "2026-12-31T10:51:38Z (about 2 hours ago, 11:51 today local time)",
    );
    expect(prompt).toContain("where it is 13:51 on Thursday");
    expect(turn.details()).toHaveLength(3);
    expect(turn.details().every((tool) => tool.beforeAnswer && tool.ok)).toBe(
      true,
    );
  });

  it("annotates a lookup the model asks for too", async () => {
    const { engine, requests } = setup({ declareFacts: false });
    await engine.respond(ask());
    expect(promptOf(requests.at(-1)!)).toContain("about 2 hours ago");
  });

  it("runs the reads in parallel", async () => {
    let running = 0;
    let most = 0;
    const run = async () => {
      most = Math.max(most, ++running);
      await Bun.sleep(20);
      running--;
      return { note: "SITUATION-RESULT" };
    };
    const { engine } = setup({
      tools: { situation: { run }, oncall: { run }, problem: { run } },
    });
    await engine.respond(ask());
    expect(most).toBe(3);
  });

  it("leaves a late read out and still answers", async () => {
    const { engine, requests } = setup({
      model: () => say("Gut."),
      tools: {
        oncall: {
          run: async () => {
            await Bun.sleep(200);
            return { note: "ONCALL-RESULT" };
          },
        },
      },
      deps: { preloadTimeoutMs: 30 },
    });
    const turn = ask();
    await engine.respond(turn);
    expect(promptOf(requests[0]!)).not.toContain("ONCALL-RESULT");
    expect(promptOf(requests[0]!)).toContain("SITUATION-RESULT");
    expect(
      turn.details().find((tool) => tool.name === "oncall_whoIsOnCallForSystem"),
    ).toMatchObject({ ok: false, error: "Not done in time" });
  });

  it("gives nothing about a system the person may not read", async () => {
    const { engine, requests, ran } = setup({
      model: () => say("Gut."),
      tools: {
        situation: {
          run: async () => {
            throw new Error("Forbidden");
          },
        },
        oncall: { rules: ["oncall.schedule.read"] },
      },
    });
    await engine.respond(ask());
    const prompt = promptOf(requests[0]!);
    expect(prompt).not.toContain("SITUATION-RESULT");
    expect(prompt).not.toContain("ONCALL-RESULT");
    expect(prompt).toContain("PROBLEM-RESULT");
    expect(toolsRan(ran)).not.toContain("oncall_whoIsOnCallForSystem");
  });

  it("reads nothing and asks nothing when the tool budget is used up", async () => {
    let checks = 0;
    const { engine, requests, ran } = setup({
      deps: {
        enforceToolBudget: async () => {
          if (++checks > 1) throw new ToolBudgetExceededError(60, 60);
        },
      },
    });
    await expect(engine.respond(ask())).rejects.toThrow(ToolBudgetExceededError);
    expect(ran).toEqual([]);
    expect(requests).toEqual([]);
  });

  it("reads nothing ahead for a composed text", async () => {
    const { engine, ran } = setup({ model: () => say("Gut.") });
    await engine.compose({
      connectionId: "c",
      instruction: "Describe it.",
      variables: {},
      locale: "de",
      maxWords: 30,
      calleeUserId: "alice",
      facts: { system: SYSTEM_ID },
      signal: new AbortController().signal,
    });
    expect(ran).toEqual([]);
  });

  it("never says an id of the call", async () => {
    const { engine } = setup({
      model: () => say(`Das System ${SYSTEM_ID} ist gestört.`),
    });
    expect(await engine.respond(ask())).toEqual({
      kind: "speak",
      text: "Das System ist gestört.",
    });
  });
});

describe("a call without ids", () => {
  it("resolves the system by its exact name", async () => {
    const { engine, requests, ran } = setup();
    await engine.respond(ask({ facts: null, systemName: "webshop" }));
    expect(ran[0]).toMatchObject({
      tool: "catalog_listSystems",
      input: { query: "webshop" },
    });
    expect(toolsRan(ran)).toContain("catalog_getSystemSituation");
    expect(toolsRan(ran)).not.toContain("problems_getProblem");
    expect(requests).toHaveLength(1);
  });

  it.each([
    ["none", "Lager"],
    ["several", "Twin"],
  ])("reads no system when %s matches", async (_case, systemName) => {
    const { engine, ran } = setup({
      model: () => say("Gut."),
      tools: {
        systems: {
          run: async () => ({
            systems: [
              { id: "a", name: "Twin" },
              { id: "b", name: "Twin" },
            ],
          }),
        },
      },
    });
    await engine.respond(ask({ facts: null, systemName }));
    expect(toolsRan(ran)).toEqual(["catalog_listSystems"]);
  });
});

describe("a call that only knows the title of its problem", () => {
  // Without it, the assistant once gave the start of another anomaly.
  it("reads exactly that problem ahead", async () => {
    const { engine, requests, ran } = setup();
    await engine.respond(
      ask({ facts: null, problemTitle: "P95 above normal on Webshop" }),
    );
    expect(ran).toContainEqual({
      tool: "problems_getProblem",
      input: { id: PROBLEM_ID },
      user: "alice",
    });
    expect(promptOf(requests[0]!)).toContain("PROBLEM-RESULT");
    expect(requests).toHaveLength(1);
  });

  it("reads no problem when two have the title", async () => {
    const title = "P95 above normal on Webshop";
    const { engine, ran } = setup({
      tools: {
        problems: {
          run: async () => ({
            problems: [
              { id: "a", title },
              { id: "b", title },
            ],
          }),
        },
      },
    });
    await engine.respond(ask({ facts: null, problemTitle: title }));
    expect(toolsRan(ran)).not.toContain("problems_getProblem");
  });
});

describe("the next turn of the same call", () => {
  it("reuses what was read, within a minute", async () => {
    let now = NOW.getTime();
    const { engine, requests, ran } = setup({
      deps: { cache: memoryCache(), now: () => new Date(now) },
    });
    await engine.respond(ask());
    now += 30_000;
    const second = ask({ transcript: "Wer noch?" });
    await engine.respond(second);
    expect(ran).toHaveLength(3);
    expect(promptOf(requests[1]!)).toContain("ONCALL-RESULT");
    expect(second.details()).toHaveLength(3);
    now += 40_000;
    await engine.respond(ask());
    expect(ran).toHaveLength(6);
  });

  it("never shares between two people or two calls", async () => {
    const { engine, requests, ran } = setup({
      model: () => say("Gut."),
      deps: { cache: memoryCache() },
      tools: {
        situation: {
          run: async (_input, user) => ({ note: `SITUATION-OF-${user}` }),
        },
      },
    });
    await engine.respond(ask({ userId: "alice" }));
    await engine.respond(ask({ userId: "bob" }));
    expect(promptOf(requests[1]!)).toContain("SITUATION-OF-bob");
    expect(promptOf(requests[1]!)).not.toContain("SITUATION-OF-alice");
    await engine.respond(ask({ userId: "alice", callId: "call-2" }));
    expect(ran).toHaveLength(9);
  });

  it("keeps working when the cache does not", async () => {
    const down = async () => {
      throw new Error("down");
    };
    const { engine, requests } = setup({
      deps: { cache: { get: down, set: down } },
    });
    await engine.respond(ask());
    expect(requests).toHaveLength(1);
  });
});

describe("a read that is late", () => {
  const slow = () => {
    const done = Promise.withResolvers<unknown>();
    let runs = 0;
    return {
      run: async () => {
        runs++;
        return done.promise;
      },
      finish: () => done.resolve({ note: "ONCALL-RESULT" }),
      runs: () => runs,
    };
  };
  const askedForOncall = (options: ModelOptions) => {
    const seen = promptOf(options);
    return seen.includes("ONCALL-RESULT")
      ? say("Bob.")
      : calls("oncall_whoIsOnCallForSystem", { systemId: SYSTEM_ID });
  };

  it("keeps running, and the model that asks for it gets that same read", async () => {
    const oncall = slow();
    const { engine, requests } = setup({
      model: (options) => {
        if (!promptOf(options).includes("ONCALL-RESULT"))
          setTimeout(oncall.finish, 5);
        return askedForOncall(options);
      },
      tools: { oncall },
      deps: { preloadTimeoutMs: 10 },
    });
    expect(await engine.respond(ask())).toEqual({ kind: "speak", text: "Bob." });
    expect(oncall.runs()).toBe(1);
    expect(requests).toHaveLength(2);
  });

  it("is stored for the next turn once it is done", async () => {
    const oncall = slow();
    const { engine, requests } = setup({
      model: () => say("Gut."),
      tools: { oncall },
      deps: { preloadTimeoutMs: 10, cache: memoryCache() },
    });
    await engine.respond(ask());
    oncall.finish();
    await Bun.sleep(5);
    await engine.respond(ask());
    expect(promptOf(requests[1]!)).toContain("ONCALL-RESULT");
    expect(oncall.runs()).toBe(1);
  });

  it("is waited for by the next turn instead of being started again", async () => {
    const oncall = slow();
    const { engine } = setup({
      model: () => say("Gut."),
      tools: { oncall },
      deps: { preloadTimeoutMs: 10, cache: memoryCache() },
    });
    await engine.respond(ask());
    await engine.respond(ask());
    expect(oncall.runs()).toBe(1);
    oncall.finish();
  });
});

describe("reading ahead when the call starts", () => {
  const start = ({ userId = "alice" } = {}) => ({
    callId: "call-1",
    calleeUserId: userId,
    facts: { system: SYSTEM_ID, problem: PROBLEM_ID },
    variables: { "system.name": "Webshop" },
    signal: new AbortController().signal,
  });

  it("lets the first question find the reads done, without asking the model", async () => {
    const { engine, requests, ran } = setup({
      deps: { cache: memoryCache() },
    });
    await engine.prepare!(start());
    expect(ran).toHaveLength(3);
    expect(requests).toHaveLength(0);
    await engine.respond(ask());
    expect(ran).toHaveLength(3);
    expect(promptOf(requests[0]!)).toContain("ONCALL-RESULT");
  });

  it("reads as the person on the call, within their tool budget and audited", async () => {
    const audited: string[] = [];
    const { engine, ran } = setup({
      deps: {
        cache: memoryCache(),
        recordToolCall: async ({ toolName, principal }) => {
          audited.push(`${principal.type === "user" ? principal.id : ""} ${toolName}`);
        },
      },
    });
    await engine.prepare!(start({ userId: "bob" }));
    expect(ran.every((entry) => entry.user === "bob")).toBe(true);
    expect(audited).toHaveLength(3);
    const spent = setup({
      deps: {
        enforceToolBudget: async () => {
          throw new ToolBudgetExceededError(60, 60);
        },
      },
    });
    await spent.engine.prepare!(start());
    expect(spent.ran).toEqual([]);
  });

  it("is picked up by a question asked while it still runs", async () => {
    const done = Promise.withResolvers<unknown>();
    const { engine, ran } = setup({
      model: () => say("Gut."),
      tools: { oncall: { run: () => done.promise } },
      deps: { cache: memoryCache() },
    });
    const ahead = engine.prepare!(start());
    const turn = engine.respond(ask());
    setTimeout(() => done.resolve({ note: "ONCALL-RESULT" }), 20);
    await Promise.all([ahead, turn]);
    expect(
      ran.filter((entry) => entry.tool === "oncall_whoIsOnCallForSystem"),
    ).toHaveLength(1);
  });
});

describe("the rules of the call", () => {
  it("tells the model about time, ids, statuses and other problems", async () => {
    const { engine, requests } = setup({ model: () => say("Gut.") });
    await engine.respond(ask({ timeZone: null }));
    const prompt = promptOf(requests[0]!);
    expect(prompt).toContain("in UTC ist es");
    expect(prompt).toContain("beeinträchtigt");
    expect(prompt).toContain("laut den Daten");
    expect(prompt).toContain("according to the data");
    expect(prompt).toContain("system.issues");
    expect(prompt).toContain("is not the start of this one");
    expect(prompt).toContain('This call is about the system \\"Webshop\\"');
  });
});
