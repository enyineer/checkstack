import { afterEach, describe, expect, setSystemTime, test } from "bun:test";
import type {
  CoreToSatelliteMessage,
  ResultMessage,
} from "@checkstack/satellite-common";
import { ConnectionLostError } from "./connection-lost";
import { SatelliteClient } from "./satellite-client";

type Received = Record<string, unknown>;

interface Core {
  received: Received[];
  connections: number;
  send: (message: CoreToSatelliteMessage) => void;
  /** End every connection from the core's side. */
  drop: () => void;
}

const cleanup: (() => void | Promise<void>)[] = [];
afterEach(async () => {
  for (const step of cleanup.splice(0)) await step();
  setSystemTime();
});

/** A core on a real socket; `onMessage` plays its part after the login. */
async function connect({
  acknowledges = true,
  answersLogin = () => true,
  heartbeatIntervalMs,
  onMessage,
}: {
  acknowledges?: boolean;
  answersLogin?: (core: Core) => boolean;
  heartbeatIntervalMs?: number;
  onMessage?: (args: { message: Received; core: Core }) => void;
} = {}) {
  const sockets = new Set<Bun.ServerWebSocket<undefined>>();
  const core: Core = {
    received: [],
    connections: 0,
    send: (message) => {
      for (const ws of sockets) ws.send(JSON.stringify(message));
    },
    drop: () => {
      for (const ws of sockets) ws.close(1001, "restart");
    },
  };
  const server = Bun.serve({
    port: 0,
    fetch: (request, self) =>
      self.upgrade(request)
        ? undefined
        : new Response("upgrade required", { status: 426 }),
    websocket: {
      open: (ws) => {
        core.connections++;
        sockets.add(ws);
      },
      close: (ws) => {
        sockets.delete(ws);
      },
      message: (ws, raw) => {
        const message = JSON.parse(String(raw)) as Received;
        core.received.push(message);
        if (message.type === "authenticate" && answersLogin(core)) {
          ws.send(
            JSON.stringify({
              type: "authenticated",
              satelliteId: "sat-1",
              assignments: [],
              protocolVersion: 1,
              ...(acknowledges ? { acknowledges } : {}),
            }),
          );
        }
        onMessage?.({ message, core });
      },
    },
  });
  let logins = 0;
  const client = new SatelliteClient({
    coreUrl: `http://localhost:${server.port}`,
    clientId: "sat-1",
    token: "csat_x",
    version: "1.0.0",
    handshakeTimeoutMs: 200,
    heartbeatIntervalMs,
    onAssignments: () => {
      logins++;
    },
  });
  cleanup.push(() => client.disconnect(), () => server.stop(true));
  await client.connect();
  await until(() => logins === 1);
  return { client, core, logins: () => logins };
}

async function until(condition: () => boolean): Promise<void> {
  for (let i = 0; i < 250; i++) {
    if (condition()) return;
    await Bun.sleep(20);
  }
  throw new Error("Timed out");
}

const result = (configId: string): ResultMessage => ({
  type: "result",
  configId,
  systemId: "system-1",
  status: "healthy",
  executedAt: new Date().toISOString(),
});

const results = (core: Core) =>
  core.received.filter((message) => message.type === "result");

describe("result delivery", () => {
  test("a result lost with its connection is sent again under the same id", async () => {
    const { client, core } = await connect({
      onMessage: ({ message, core: self }) => {
        if (message.type !== "result") return;
        // The first one is lost: the core goes away without confirming it.
        if (results(self).length === 1) self.drop();
        else {
          self.send({ type: "result_ack", resultId: String(message.resultId) });
        }
      },
    });
    client.sendResult(result("a"));
    await until(() => results(core).length === 2);
    const [first, second] = results(core);
    expect(second.resultId).toBe(first.resultId);
    expect(Number(second.ageMs)).toBeGreaterThan(Number(first.ageMs));

    // Confirmed now: a further reconnect sends nothing.
    core.drop();
    await until(() => core.connections === 3);
    await Bun.sleep(100);
    expect(results(core)).toHaveLength(2);
  });

  test("results finished while the core is away arrive with their age", async () => {
    const { client, core } = await connect({
      onMessage: ({ message, core: self }) => {
        if (message.type === "result") {
          self.send({ type: "result_ack", resultId: String(message.resultId) });
        }
      },
    });
    core.drop();
    await until(() => core.connections === 1 && results(core).length === 0);
    await Bun.sleep(30);
    // A check that kept running during the outage.
    client.sendResult(result("offline"));
    await Bun.sleep(40);
    await until(() => results(core).length === 1);
    expect(Number(results(core)[0].ageMs)).toBeGreaterThanOrEqual(30);
  });

  test("a core that confirms nothing gets each result once", async () => {
    const { client, core } = await connect({ acknowledges: false });
    client.sendResult(result("a"));
    await until(() => results(core).length === 1);
    core.drop();
    await until(() => core.connections === 2);
    await Bun.sleep(100);
    expect(results(core)).toHaveLength(1);
  });

  test("the age does not depend on the clock", async () => {
    const { client, core } = await connect();
    setSystemTime(new Date("2001-01-01T00:00:00Z"));
    client.sendResult(result("a"));
    await until(() => results(core).length === 1);
    expect(Number(results(core)[0].ageMs)).toBeLessThan(1000);
  });
});

describe("a connection that is open but dead", () => {
  test("is replaced when a core that confirms heartbeats falls silent", async () => {
    const { client, core } = await connect({ heartbeatIntervalMs: 50 });
    client.sendResult(result("a"));
    await until(() => core.connections === 2);
    // What was written into the dead connection is not lost.
    await until(() => results(core).length >= 2);
  });

  test("stays while the core confirms heartbeats", async () => {
    const { core } = await connect({
      heartbeatIntervalMs: 50,
      onMessage: ({ message, core: self }) => {
        if (message.type === "heartbeat") self.send({ type: "heartbeat_ack" });
      },
    });
    await Bun.sleep(500);
    expect(core.connections).toBe(1);
  });

  test("silence means nothing from a core that confirms no heartbeats", async () => {
    const { core } = await connect({
      heartbeatIntervalMs: 50,
      acknowledges: false,
    });
    await Bun.sleep(500);
    expect(core.connections).toBe(1);
  });

  test("a login without an answer is started over", async () => {
    const { core } = await connect({
      answersLogin: ({ connections }) => connections > 1,
    });
    expect(core.connections).toBe(2);
  });
});

describe("a lost connection", () => {
  test("ends pending secret requests at once, as a lost connection", async () => {
    const { client } = await connect({
      onMessage: ({ message, core }) => {
        if (message.type === "request_config_secrets") core.drop();
      },
    });
    const config = client.requestConfigSecrets({ configId: "c", runId: "r" });
    const run = client.requestRunSecrets({
      configId: "c",
      collectorId: "i",
      runId: "r",
    });
    const capability = client.requestCapabilitySecret({
      kind: "telemetry.pull",
      payload: {},
    });
    await expect(config).rejects.toBeInstanceOf(ConnectionLostError);
    await expect(run).rejects.toBeInstanceOf(ConnectionLostError);
    expect((await capability).error).toContain("Lost the connection");

    // Not connected yet: a request does not even start to wait.
    await expect(
      client.requestConfigSecrets({ configId: "c", runId: "r" }),
    ).rejects.toBeInstanceOf(ConnectionLostError);
  });

  test("a refused secret is not a lost connection", async () => {
    const { client } = await connect({
      onMessage: ({ message, core }) => {
        if (message.type !== "request_config_secrets") return;
        core.send({
          type: "config_secrets",
          requestId: String(message.requestId),
          error: "no such secret",
        });
      },
    });
    const refused = client.requestConfigSecrets({ configId: "c", runId: "r" });
    await expect(refused).rejects.toThrow("no such secret");
    await expect(refused).rejects.not.toBeInstanceOf(ConnectionLostError);
  });
});
