import { afterAll, beforeAll, expect, it } from "bun:test";
import { evaluateAssertionSet, normalizeAssertionSet } from "@checkstack/common";
import {
  describeItInProcess,
  freePort,
  startTestRconServer,
  type TestRconServer,
} from "@checkstack/test-utils-backend";
import { MinecraftPlayersCollector, SourceStatusCollector } from "./collectors";
import { CommandCollector, commandResultContract } from "./command-collector";
import { RconHealthCheckStrategy } from "./strategy";

// The REAL strategy (rcon-srcds client, real Source RCON packets over TCP)
// against the in-process Source RCON server from test-utils-backend, with the
// REAL command / Minecraft / Source collectors.
//
// Contract decisions (healthcheck-collectors.md):
// - Whatever text the game server answers (empty, an error message, "Unknown
//   command") is a COMPLETED command: `response` is an assertable metric.
// - Wrong password (auth response id -1), an unreachable port or a connection
//   that stalls: createClient / exec rejects (transport failure).

const PASSWORD = "it-rcon-pass";

const SOURCE_STATUS = `hostname: "IT Source Server"
version : 1.38.5.0/13850 1341/8012 secure
map     : de_dust2
players : 8 humans, 2 bots (24 max)
# userid name uniqueid connected ping loss state rate`;

let server: TestRconServer;

function config(overrides: Record<string, unknown> = {}) {
  return { host: server.host, port: server.port, password: PASSWORD, timeout: 3000, ...overrides };
}

async function withClient<T>({
  overrides,
  fn,
}: {
  overrides?: Record<string, unknown>;
  fn: (client: Awaited<ReturnType<RconHealthCheckStrategy["createClient"]>>["client"]) => Promise<T>;
}): Promise<T> {
  const connected = await new RconHealthCheckStrategy().createClient({ config: config(overrides) });
  try {
    return await fn(connected.client);
  } finally {
    connected.close();
  }
}

function verdictOf({
  rules,
  result,
}: {
  rules: Array<{ field: string; operator: string; value?: string | number | boolean }>;
  result: Record<string, unknown>;
}) {
  return evaluateAssertionSet({ set: normalizeAssertionSet(rules), result }).verdict;
}

describeItInProcess("rcon strategy + collectors", () => {
  beforeAll(async () => {
    server = await startTestRconServer({
      password: PASSWORD,
      handler: (command) => {
        if (command === "status") return SOURCE_STATUS;
        if (command === "list") return "There are 3 of a max of 20 players online: Alex, Steve, Kim";
        if (command === "nothing") return "";
        if (command === "bogus") return "Unknown command. Type \"help\" for help.";
        return `echo: ${command}`;
      },
    });
  });

  afterAll(async () => {
    await server.stop();
  });

  it("authenticates and returns the command output as the response metric", async () => {
    const out = await withClient({
      fn: (client) =>
        new CommandCollector().execute({
          config: { command: "say hello" },
          client,
          pluginId: "healthcheck-rcon",
        }),
    });
    expect(out.error).toBeUndefined();
    expect(out.result.response).toBe("echo: say hello");
    expect(server.commands).toContain("say hello");
    expect(
      verdictOf({
        rules: [{ field: "response", operator: "contains", value: "say hello" }],
        result: out.result,
      }),
    ).toBe("healthy");
    for (const field of Object.keys(commandResultContract.assertable)) {
      expect(out.result).toHaveProperty(field);
    }
  });

  it("an 'Unknown command' reply is a COMPLETED command, not an error", async () => {
    const out = await withClient({
      fn: (client) =>
        new CommandCollector().execute({
          config: { command: "bogus" },
          client,
          pluginId: "healthcheck-rcon",
        }),
    });
    expect(out.error).toBeUndefined();
    expect(out.result.response).toContain("Unknown command");
    expect(
      verdictOf({
        rules: [{ field: "response", operator: "notContains", value: "Unknown command" }],
        result: out.result,
      }),
    ).not.toBe("healthy");
  });

  it("the Minecraft players collector parses the real 'list' reply", async () => {
    const out = await withClient({
      fn: (client) =>
        new MinecraftPlayersCollector().execute({
          config: {},
          client,
          pluginId: "healthcheck-rcon",
        }),
    });
    expect(out.error).toBeUndefined();
    expect(out.result.onlinePlayers).toBe(3);
    expect(out.result.maxPlayers).toBe(20);
    expect(out.result.playerNames).toEqual(["Alex", "Steve", "Kim"]);
    expect(
      verdictOf({
        rules: [{ field: "onlinePlayers", operator: "lessThan", value: 20 }],
        result: out.result,
      }),
    ).toBe("healthy");
  });

  it("the Source status collector parses the real 'status' reply", async () => {
    const out = await withClient({
      fn: (client) =>
        new SourceStatusCollector().execute({
          config: {},
          client,
          pluginId: "healthcheck-rcon",
        }),
    });
    expect(out.error).toBeUndefined();
    expect(out.result.hostname).toBe("IT Source Server");
    expect(out.result.map).toBe("de_dust2");
    expect(out.result.humanPlayers).toBe(8);
    expect(out.result.botPlayers).toBe(2);
    expect(out.result.maxPlayers).toBe(24);
  });

  it("several commands on one connection run in order", async () => {
    const before = server.commands.length;
    await withClient({
      fn: async (client) => {
        const first = await client.exec("one");
        const second = await client.exec("two");
        expect(first.response).toBe("echo: one");
        expect(second.response).toBe("echo: two");
      },
    });
    expect(server.commands.slice(before)).toEqual(["one", "two"]);
  });

  it("a wrong password rejects createClient (auth response id -1)", async () => {
    await expect(
      new RconHealthCheckStrategy().createClient({ config: config({ password: "wrong-password" }) }),
    ).rejects.toThrow();
  });

  it("an unreachable port rejects createClient quickly", async () => {
    const closedPort = await freePort();
    const started = Date.now();
    await expect(
      new RconHealthCheckStrategy().createClient({ config: config({ port: closedPort, timeout: 2000 }) }),
    ).rejects.toThrow();
    expect(Date.now() - started).toBeLessThan(5000);
  });

  it("a server that never answers times out as a transport error", async () => {
    const silent = await startTestRconServer({
      password: PASSWORD,
      handler: () => new Promise<string>(() => {}),
    });
    try {
      const started = Date.now();
      const out = await withClient({
        overrides: { port: silent.port, timeout: 1000 },
        fn: (client) =>
          new CommandCollector()
            .execute({
              config: { command: "hang" },
              client,
              pluginId: "healthcheck-rcon",
            })
            .catch((error: unknown) => ({ error: String(error) })),
      });
      expect((out as { error?: string }).error).toBeTruthy();
      expect(Date.now() - started).toBeLessThan(4000);
    } finally {
      await silent.stop();
    }
  });
});
