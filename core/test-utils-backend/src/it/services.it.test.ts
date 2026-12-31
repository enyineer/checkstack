/**
 * Smoke test for `docker-compose-it.yml`: connects to every service with the
 * simplest real client call, proving the stack is up and that the connection
 * info in `itServices` matches it. Run with
 * `CHECKSTACK_IT=1 CHECKSTACK_IT_PROTOCOLS=1 bun test services.it.test`
 * (see `bun run test:it:protocols`).
 *
 * In-process-only protocols (HTTP, TCP, TLS, gRPC, webhooks, RCON) have no
 * container; their helpers are unit-tested in `it-helpers.test.ts`.
 */
import { readFileSync } from "node:fs";
import net from "node:net";
import { Resolver } from "node:dns/promises";
import { describe, expect, it } from "bun:test";
import { S3Client } from "bun";
import { Redis } from "ioredis";
import { Client as LdapClient } from "ldapts";
import { createConnection, type RowDataPacket } from "mysql2/promise";
import nodemailer from "nodemailer";
import pg from "pg";
import { Client as SshClient } from "ssh2";
import { describeItService, itServices, waitFor } from "./index";

async function sshExec({
  authentication,
  command,
}: {
  authentication: { password: string } | { privateKey: Buffer };
  command: string;
}): Promise<string> {
  const { host, port, passwordUser } = itServices.ssh;
  return new Promise((resolve, reject) => {
    const client = new SshClient();
    client
      .on("ready", () => {
        client.exec(command, (error, stream) => {
          if (error) {
            client.end();
            reject(error);
            return;
          }
          let output = "";
          stream.on("data", (chunk: Buffer) => (output += chunk.toString()));
          stream.on("close", () => {
            client.end();
            resolve(output.trim());
          });
        });
      })
      .on("error", reject)
      .connect({ host, port, username: passwordUser, readyTimeout: 20_000, ...authentication });
  });
}

describeItService("mysql", "mysql", () => {
  it("answers SELECT 1", async () => {
    const { host, port, user, password, database } = itServices.mysql;
    const connection = await createConnection({ host, port, user, password, database });
    try {
      const [rows] = await connection.query<RowDataPacket[]>("SELECT 1 AS one");
      expect(rows[0]?.one).toBe(1);
    } finally {
      await connection.end();
    }
  });
});

describeItService("postgres", "postgres", () => {
  it("answers SELECT 1", async () => {
    const client = new pg.Client({ connectionString: itServices.postgres.url });
    await client.connect();
    try {
      const result = await client.query("SELECT 1 AS one");
      expect(result.rows).toEqual([{ one: 1 }]);
    } finally {
      await client.end();
    }
  });
});

describeItService("redis", "redis", () => {
  it("answers PING for the default user and enforces the read-only ACL user", async () => {
    const { host, port, password, readerUser, readerPassword } = itServices.redis;
    const admin = new Redis({ host, port, password });
    const reader = new Redis({ host, port, username: readerUser, password: readerPassword });
    try {
      expect(await admin.ping()).toBe("PONG");
      expect(await admin.set("it:smoke", "1")).toBe("OK");
      expect(await reader.get("it:smoke")).toBe("1");
      await expect(reader.set("it:smoke", "2")).rejects.toThrow(/NOPERM/);
      await admin.del("it:smoke");
    } finally {
      admin.disconnect();
      reader.disconnect();
    }
  });
});

describeItService("ssh", "ssh", () => {
  it("runs `echo ok` with a password", async () => {
    const output = await sshExec({
      authentication: { password: itServices.ssh.password },
      command: "echo ok",
    });
    expect(output).toBe("ok");
  });

  it("runs `echo ok` with an ed25519 key", async () => {
    const output = await sshExec({
      authentication: { privateKey: readFileSync(itServices.ssh.keyPath) },
      command: "echo ok",
    });
    expect(output).toBe("ok");
  });

  it("runs `echo ok` with an RSA key", async () => {
    const output = await sshExec({
      authentication: { privateKey: readFileSync(itServices.ssh.rsaKeyPath) },
      command: "echo ok",
    });
    expect(output).toBe("ok");
  });
});

describeItService("dns", "dns", () => {
  function resolver(): Resolver {
    const instance = new Resolver({ timeout: 2000, tries: 2 });
    instance.setServers([`${itServices.dns.host}:${itServices.dns.port}`]);
    return instance;
  }

  it("resolves the fixture zone", async () => {
    const { records } = itServices.dns;
    const dns = resolver();
    const addresses = await waitFor({
      check: () => dns.resolve4(records.a.name),
      description: "CoreDNS A answer",
    });
    expect(addresses).toEqual(records.a.addresses);
    expect(await dns.resolve6(records.aaaa.name)).toEqual(records.aaaa.addresses);
    expect(await dns.resolveCname(records.cname.name)).toEqual([records.cname.target]);
    const mx = await dns.resolveMx(records.mx.name);
    // Bun 1.5 adds `type: "MX"` to each record; only the zone's data matters here.
    expect(
      mx
        .toSorted((a, b) => a.priority - b.priority)
        .map(({ exchange, priority }) => ({ exchange, priority })),
    ).toEqual(records.mx.exchanges);
    expect((await dns.resolveTxt(records.txt.name)).map((chunks) => chunks.join(""))).toEqual([
      records.txt.value,
    ]);
    await expect(dns.resolve4(records.missing)).rejects.toMatchObject({ code: "ENOTFOUND" });
  });
});

describeItService("dnsDrift", "dns-drift", () => {
  it("serves the same zone with a drifted SOA serial and drift record", async () => {
    const instance = new Resolver({ timeout: 2000, tries: 2 });
    instance.setServers([`${itServices.dnsDrift.host}:${itServices.dnsDrift.port}`]);
    const soa = await waitFor({
      check: () => instance.resolveSoa(itServices.dns.zone),
      description: "drift CoreDNS SOA answer",
    });
    expect(soa.serial).toBe(2024010102);
    expect(await instance.resolve4("drift.it.test")).toEqual(["10.99.0.41"]);
  });
});

describeItService("mailpit", "mailpit (SMTP + API)", () => {
  it("accepts a message over SMTP and lists it through the HTTP API", async () => {
    const { host, smtpPort, apiUrl } = itServices.mailpit;
    const subject = `it-smoke-${crypto.randomUUID()}`;
    const transport = nodemailer.createTransport({ host, port: smtpPort, secure: false });
    await transport.sendMail({
      from: "it@checkstack.test",
      to: "ops@checkstack.test",
      subject,
      text: "hello from the smoke test",
    });
    const message = await waitFor({
      description: "message in Mailpit",
      check: async () => {
        const response = await fetch(`${apiUrl}/api/v1/messages`);
        const body = (await response.json()) as { messages: { ID: string; Subject: string }[] };
        return body.messages.find((entry) => entry.Subject === subject);
      },
    });
    expect(message.Subject).toBe(subject);
    await fetch(`${apiUrl}/api/v1/messages`, {
      method: "DELETE",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ IDs: [message.ID] }),
    });
  });
});

describeItService("gotify", "gotify", () => {
  it("is healthy and lets the admin create an application token", async () => {
    const { url, adminUser, adminPassword } = itServices.gotify;
    const health = await fetch(`${url}/health`);
    expect(await health.json()).toMatchObject({ health: "green", database: "green" });
    const response = await fetch(`${url}/application`, {
      method: "POST",
      headers: {
        authorization: `Basic ${btoa(`${adminUser}:${adminPassword}`)}`,
        "content-type": "application/json",
      },
      body: JSON.stringify({ name: `it-smoke-${crypto.randomUUID()}` }),
    });
    expect(response.status).toBe(200);
    const application = (await response.json()) as { id: number; token: string };
    expect(application.token.length).toBeGreaterThan(5);
    await fetch(`${url}/application/${application.id}`, {
      method: "DELETE",
      headers: { authorization: `Basic ${btoa(`${adminUser}:${adminPassword}`)}` },
    });
  });
});

describeItService("ldap", "ldap", () => {
  it("binds as admin, searches users and binds as a fixture user", async () => {
    const { url, adminDn, adminPassword, usersDn, groupsDn, users, groups } = itServices.ldap;
    const admin = new LdapClient({ url });
    try {
      await admin.bind(adminDn, adminPassword);
      const people = await admin.search(usersDn, { scope: "sub", filter: "(objectClass=inetOrgPerson)" });
      expect(people.searchEntries.map((entry) => entry.dn).toSorted()).toEqual(
        [users.alice.dn, users.bob.dn].toSorted(),
      );
      const found = await admin.search(groupsDn, { scope: "sub", filter: "(objectClass=groupOfNames)" });
      expect(found.searchEntries.map((entry) => entry.dn).toSorted()).toEqual(
        [groups.admins.dn, groups.operators.dn].toSorted(),
      );
    } finally {
      await admin.unbind();
    }
    const user = new LdapClient({ url });
    try {
      await user.bind(users.bob.dn, users.bob.password);
    } finally {
      await user.unbind();
    }
    const wrong = new LdapClient({ url });
    try {
      await expect(wrong.bind(users.bob.dn, "not-the-password")).rejects.toThrow();
    } finally {
      await wrong.unbind();
    }
  });
});

describeItService("keycloak", "keycloak", () => {
  it("serves the SAML IdP descriptor of the imported realm", async () => {
    const { samlDescriptorUrl, realm } = itServices.keycloak;
    const response = await fetch(samlDescriptorUrl);
    expect(response.status).toBe(200);
    const xml = await response.text();
    expect(xml).toContain("EntityDescriptor");
    expect(xml).toContain("IDPSSODescriptor");
    expect(xml).toContain(`/realms/${realm}`);
  });
});

describeItService("jenkins", "jenkins", () => {
  const auth = () =>
    `Basic ${btoa(`${itServices.jenkins.user}:${itServices.jenkins.apiToken}`)}`;

  it("authenticates with the fixed API token", async () => {
    const response = await fetch(`${itServices.jenkins.url}/whoAmI/api/json`, {
      headers: { authorization: auth() },
    });
    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({
      name: itServices.jenkins.user,
      authenticated: true,
    });
  });

  it("has the fixture job and an offline agent", async () => {
    const { url, freestyleJob, offlineNode } = itServices.jenkins;
    const job = await fetch(`${url}/job/${freestyleJob}/api/json`, {
      headers: { authorization: auth() },
    });
    expect(job.status).toBe(200);
    const node = await fetch(`${url}/computer/${offlineNode}/api/json`, {
      headers: { authorization: auth() },
    });
    expect(await node.json()).toMatchObject({ offline: true });
  });
});

describeItService("asterisk", "asterisk", () => {
  it("serves ARI", async () => {
    const { ariUrl, ariUser, ariPassword } = itServices.asterisk;
    const response = await fetch(`${ariUrl}/ari/asterisk/info`, {
      headers: { authorization: `Basic ${btoa(`${ariUser}:${ariPassword}`)}` },
    });
    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({ build: expect.anything() });
  });
});

describeItService("goalert", "goalert", () => {
  it("serves its health endpoint and signs the admin in", async () => {
    const { url, adminUser, adminPassword } = itServices.goalert;
    expect((await fetch(`${url}/health`)).status).toBe(200);
    const login = await fetch(`${url}/api/v2/identity/providers/basic`, {
      method: "POST",
      redirect: "manual",
      headers: {
        "content-type": "application/x-www-form-urlencoded",
        referer: `${url}/`,
      },
      body: new URLSearchParams({ username: adminUser, password: adminPassword }).toString(),
    });
    expect(login.headers.getSetCookie().join(";")).toContain("goalert_session.2=");
  });
});

describe("itServices registry", () => {
  it("is always loadable (no service needed)", () => {
    expect(Object.keys(itServices)).toContain("mysql");
  });
});

describeItService("minio", "minio", () => {
  it("accepts the test credentials and round-trips an object", async () => {
    const { url, accessKeyId, secretAccessKey, bucket, region } = itServices.minio;
    const client = new S3Client({ endpoint: url, accessKeyId, secretAccessKey, bucket, region });
    await client.write("smoke/ok.txt", "ok");
    expect(await client.file("smoke/ok.txt").text()).toBe("ok");
    await client.delete("smoke/ok.txt");
  });
});

describeItService("greenmail", "greenmail", () => {
  it("answers the SMTP, IMAP and POP3 greetings", async () => {
    const { host, smtpPort, imapPort, pop3Port } = itServices.greenmail;
    for (const [port, prefix] of [
      [smtpPort, "220"],
      [imapPort, "* OK"],
      [pop3Port, "+OK"],
    ] as const) {
      const greeting = await readGreeting({ host, port });
      expect(greeting.startsWith(prefix)).toBe(true);
    }
  });
});

describeItService("dovecot", "dovecot", () => {
  it("offers STARTTLS on IMAP and STLS on POP3 and refuses cleartext login", async () => {
    const { host, imapPort, pop3Port } = itServices.dovecot;
    expect(await readGreeting({ host, port: imapPort })).toContain("STARTTLS");
    expect(await readGreeting({ host, port: imapPort })).toContain("LOGINDISABLED");
    expect(await readGreeting({ host, port: pop3Port })).toStartWith("+OK");
  });
});

describeItService("mosquitto", "mosquitto", () => {
  it("accepts a TCP connection on the password, anonymous and TLS listeners", async () => {
    const { host, port, anonymousPort, tlsPort } = itServices.mosquitto;
    for (const target of [port, anonymousPort, tlsPort]) {
      await new Promise<void>((resolve, reject) => {
        const socket = net.connect({ host, port: target }, () => {
          socket.destroy();
          resolve();
        });
        socket.on("error", reject);
      });
    }
  });
});

describeItService("ldapTls", "ldap with TLS", () => {
  it("binds as admin over StartTLS (self-signed certificate)", async () => {
    const { host, port, adminDn, adminPassword } = itServices.ldapTls;
    const client = new LdapClient({ url: `ldap://${host}:${port}` });
    try {
      // Bun needs the host next to the already-connected socket.
      await client.startTLS({ host, rejectUnauthorized: false });
      await client.bind(adminDn, adminPassword);
    } finally {
      await client.unbind();
    }
  });
});

/** The first line(s) a server sends on connect. */
async function readGreeting({ host, port }: { host: string; port: number }): Promise<string> {
  return new Promise<string>((resolve, reject) => {
    const socket = net.connect({ host, port });
    socket.setTimeout(5000, () => {
      socket.destroy();
      reject(new Error(`no greeting from ${host}:${port}`));
    });
    socket.once("data", (chunk) => {
      socket.destroy();
      resolve(chunk.toString());
    });
    socket.on("error", reject);
  });
}
