import { describe, expect, it } from "bun:test";
import net from "node:net";
import tls from "node:tls";
import {
  encodeRconPacket,
  freePort,
  isItServiceEnabled,
  isProtocolItEnabled,
  loadItServices,
  selfSignedTls,
  startTestHttpServer,
  startTestRconServer,
  waitFor,
} from "./index";

describe("loadItServices", () => {
  it("defaults match docker-compose-it.yml host ports", () => {
    const services = loadItServices({ env: {} });
    expect(services.mysql.port).toBe(25_306);
    expect(services.mysql.url).toBe("mysql://ituser:it-mysql-pass@127.0.0.1:25306/checkstack_it");
    expect(services.postgres.port).toBe(25_432);
    expect(services.redis.url).toBe("redis://default:it-redis-pass@127.0.0.1:25379");
    expect(services.mailpit.apiUrl).toBe("http://127.0.0.1:25026");
    expect(services.keycloak.samlDescriptorUrl).toBe(
      "http://127.0.0.1:25081/realms/checkstack-it/protocol/saml/descriptor",
    );
    expect(services.ssh.keyPath.endsWith("test-fixtures/it/ssh/it_test_only_ed25519")).toBe(true);
  });

  it("defaults for the mail, MQTT and TLS-LDAP services match docker-compose-it.yml", () => {
    const services = loadItServices({ env: {} });
    expect(services.greenmail.smtpPort).toBe(25_035);
    expect(services.greenmail.imapsPort).toBe(25_039);
    expect(services.dovecot.imapPort).toBe(25_143);
    expect(services.dovecot.pop3sPort).toBe(25_995);
    expect(services.mosquitto.tlsPort).toBe(25_885);
    expect(services.ldapTls.port).toBe(25_390);
    expect(services.ldapTls.ldapsPort).toBe(25_636);
  });

  it("overrides host and port per service", () => {
    const services = loadItServices({
      env: { CHECKSTACK_IT_MYSQL_HOST: "db.local", CHECKSTACK_IT_MYSQL_PORT: "3307" },
    });
    expect(services.mysql.host).toBe("db.local");
    expect(services.mysql.url).toContain("@db.local:3307/");
  });

  it("rejects a non-numeric port", () => {
    expect(() => loadItServices({ env: { CHECKSTACK_IT_SSH_PORT: "abc" } })).toThrow(/SSH_PORT/);
  });
});

describe("gating", () => {
  it("needs both flags for the protocol lane", () => {
    expect(isProtocolItEnabled({ env: {} })).toBe(false);
    expect(isProtocolItEnabled({ env: { CHECKSTACK_IT: "1" } })).toBe(false);
    expect(isProtocolItEnabled({ env: { CHECKSTACK_IT: "1", CHECKSTACK_IT_PROTOCOLS: "1" } })).toBe(
      true,
    );
    expect(isProtocolItEnabled({ env: { CHECKSTACK_IT: "1", CHECKSTACK_IT_PROTOCOLS: "0" } })).toBe(
      false,
    );
  });

  it("honours CHECKSTACK_IT_SKIP_SERVICES and rejects unknown names", () => {
    const env = {
      CHECKSTACK_IT: "1",
      CHECKSTACK_IT_PROTOCOLS: "1",
      CHECKSTACK_IT_SKIP_SERVICES: "jenkins, keycloak",
    };
    expect(isItServiceEnabled({ service: "mysql", env })).toBe(true);
    expect(isItServiceEnabled({ service: "jenkins", env })).toBe(false);
    expect(isItServiceEnabled({ service: "keycloak", env })).toBe(false);
    expect(() =>
      isItServiceEnabled({
        service: "mysql",
        env: { ...env, CHECKSTACK_IT_SKIP_SERVICES: "mysqll" },
      }),
    ).toThrow(/unknown services: mysqll/);
  });
});

describe("waitFor", () => {
  it("returns the first truthy value, treating throws as not-yet", async () => {
    let calls = 0;
    const value = await waitFor({
      check: () => {
        calls += 1;
        if (calls < 3) throw new Error("not yet");
        return "ready";
      },
      intervalMs: 5,
    });
    expect(value).toBe("ready");
    expect(calls).toBe(3);
  });

  it("times out with the description and last error", async () => {
    await expect(
      waitFor({
        check: () => {
          throw new Error("boom");
        },
        timeoutMs: 30,
        intervalMs: 5,
        description: "the thing",
      }),
    ).rejects.toThrow(/waitFor\(the thing\) timed out after 30ms: last error: boom/);
  });
});

describe("freePort", () => {
  it("returns a port that can be bound", async () => {
    const port = await freePort();
    await new Promise<void>((resolve, reject) => {
      const server = net.createServer();
      server.once("error", reject);
      server.listen(port, "127.0.0.1", () => server.close(() => resolve()));
    });
  });
});

describe("startTestHttpServer", () => {
  it("records requests and lets the handler be swapped", async () => {
    const server = startTestHttpServer({ handler: () => new Response("one", { status: 201 }) });
    try {
      const first = await fetch(`${server.url}/hook?x=1`, {
        method: "POST",
        headers: { "x-test": "yes" },
        body: JSON.stringify({ a: 1 }),
      });
      expect(first.status).toBe(201);
      server.setHandler(() => new Response("two", { status: 404 }));
      expect((await fetch(`${server.url}/other`)).status).toBe(404);
      expect(server.requests).toHaveLength(2);
      expect(server.requests[0]).toMatchObject({
        method: "POST",
        path: "/hook?x=1",
        body: '{"a":1}',
        json: { a: 1 },
      });
      expect(server.requests[0]?.headers["x-test"]).toBe("yes");
      server.clear();
      expect(server.requests).toHaveLength(0);
    } finally {
      await server.stop();
    }
  });
});

describe("selfSignedTls", () => {
  it("produces a certificate a TLS client accepts when trusted", async () => {
    const material = selfSignedTls();
    const server = tls.createServer({ key: material.key, cert: material.cert }, (socket) => {
      socket.end("hello");
    });
    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
    const address = server.address();
    if (!address || typeof address !== "object") throw new Error("no address");
    try {
      const body = await new Promise<string>((resolve, reject) => {
        const socket = tls.connect({
          host: "127.0.0.1",
          port: address.port,
          ca: material.ca,
          servername: "localhost",
        });
        let data = "";
        socket.on("data", (chunk) => (data += chunk.toString()));
        socket.on("end", () => resolve(data));
        socket.on("error", reject);
      });
      expect(body).toBe("hello");
    } finally {
      server.close();
    }
  });

  it("is rejected without trust, and carries custom validity", async () => {
    const notAfter = new Date(Date.now() + 5 * 24 * 60 * 60 * 1000);
    const material = selfSignedTls({ notAfter, commonName: "it.example" });
    expect(Math.abs(material.notAfter.getTime() - notAfter.getTime())).toBeLessThan(1000);
    const { X509Certificate } = await import("node:crypto");
    const parsed = new X509Certificate(material.cert);
    expect(parsed.subject).toContain("CN=it.example");
    expect(parsed.subjectAltName).toContain("DNS:localhost");
    expect(parsed.subjectAltName).toContain("IP Address:127.0.0.1");
    // validTo has second precision.
    expect(Math.abs(new Date(parsed.validTo).getTime() - notAfter.getTime())).toBeLessThan(1000);
    expect(parsed.verify(parsed.publicKey)).toBe(true);
  });

  it("can build an already-expired certificate", () => {
    const material = selfSignedTls({
      notBefore: new Date(Date.now() - 10 * 24 * 60 * 60 * 1000),
      notAfter: new Date(Date.now() - 24 * 60 * 60 * 1000),
    });
    expect(material.notAfter.getTime()).toBeLessThan(Date.now());
  });
});

describe("startTestRconServer", () => {
  async function exchange({
    port,
    packets,
    expectedReplies,
  }: {
    port: number;
    packets: Buffer[];
    expectedReplies: number;
  }): Promise<{ id: number; type: number; body: string }[]> {
    return new Promise((resolve, reject) => {
      const replies: { id: number; type: number; body: string }[] = [];
      let pending = Buffer.alloc(0);
      const socket = net.connect(port, "127.0.0.1", () => {
        for (const packet of packets) socket.write(packet);
      });
      socket.on("data", (chunk: Buffer) => {
        pending = Buffer.concat([pending, chunk]);
        while (pending.length >= 4 && pending.length >= 4 + pending.readInt32LE(0)) {
          const size = pending.readInt32LE(0);
          replies.push({
            id: pending.readInt32LE(4),
            type: pending.readInt32LE(8),
            body: pending.subarray(12, 4 + size - 2).toString("ascii"),
          });
          pending = pending.subarray(4 + size);
        }
        if (replies.length >= expectedReplies) {
          socket.destroy();
          resolve(replies);
        }
      });
      socket.on("error", reject);
    });
  }

  it("authenticates, runs commands and records them", async () => {
    const server = await startTestRconServer({ handler: (command) => `ran ${command}` });
    try {
      const replies = await exchange({
        port: server.port,
        packets: [
          encodeRconPacket({ id: 1, type: 3, body: "it-rcon-pass" }),
          encodeRconPacket({ id: 2, type: 2, body: "list" }),
        ],
        expectedReplies: 3,
      });
      expect(replies[1]).toEqual({ id: 1, type: 2, body: "" });
      expect(replies[2]).toEqual({ id: 2, type: 0, body: "ran list" });
      expect(server.commands).toEqual(["list"]);
    } finally {
      await server.stop();
    }
  });

  it("answers a wrong password with id -1 and ignores commands", async () => {
    const server = await startTestRconServer();
    try {
      const replies = await exchange({
        port: server.port,
        packets: [encodeRconPacket({ id: 7, type: 3, body: "wrong" })],
        expectedReplies: 2,
      });
      expect(replies[1]?.id).toBe(-1);
      expect(server.commands).toEqual([]);
    } finally {
      await server.stop();
    }
  });

  it("delivers the two auth packets as separate chunks (one-packet-per-event clients)", async () => {
    const server = await startTestRconServer();
    try {
      const chunks = await new Promise<Buffer[]>((resolve, reject) => {
        const received: Buffer[] = [];
        const socket = net.connect({ host: server.host, port: server.port }, () =>
          socket.write(encodeRconPacket({ id: 1, type: 3, body: "it-rcon-pass" })),
        );
        socket.on("data", (chunk: Buffer) => {
          received.push(chunk);
          if (received.length === 2) {
            socket.destroy();
            resolve(received);
          }
        });
        socket.on("error", reject);
        setTimeout(() => reject(new Error("auth packets not delivered separately")), 2000);
      });
      // Each data event carries exactly one whole packet.
      expect(chunks[0]?.readInt32LE(8)).toBe(0);
      expect(chunks[0]?.length).toBe(4 + chunks[0]!.readInt32LE(0));
      expect(chunks[1]?.readInt32LE(8)).toBe(2);
      expect(chunks[1]?.length).toBe(4 + chunks[1]!.readInt32LE(0));
    } finally {
      await server.stop();
    }
  });
});
