import { describe, expect, it, mock } from "bun:test";
import net from "node:net";
import {
  describeEmbeddedFailure,
  EMBEDDED_POSTGRES_FLAGS,
  postgresEndpoint,
  probeTcp,
  redactDatabaseUrl,
  resolveDevDatabase,
  selectDevDatabase,
  type EmbeddedPostgresHandle,
} from "./dev-database";

const reachable = async () => true;
const unreachable = async () => false;

describe("selectDevDatabase", () => {
  it("uses a configured database that is reachable", async () => {
    const selection = await selectDevDatabase({
      configuredUrl: "postgresql://u:p@db.internal:5433/app",
      forceEmbedded: false,
      probe: reachable,
    });
    expect(selection).toEqual({
      kind: "configured",
      url: "postgresql://u:p@db.internal:5433/app",
    });
  });

  it("is an ERROR when a configured database is unreachable (never falls back)", async () => {
    const probe = mock(unreachable);
    const selection = await selectDevDatabase({
      configuredUrl: "postgresql://u:secret@db.internal:5433/app",
      forceEmbedded: false,
      probe,
    });
    expect(selection.kind).toBe("error");
    if (selection.kind !== "error") return;
    expect(selection.message).toContain("db.internal:5433");
    expect(selection.message).not.toContain("secret");
    // Only the configured database was tried: no probe of the local default.
    expect(probe).toHaveBeenCalledTimes(1);
  });

  it("is an error for a configured value that is not a postgres URL", async () => {
    const selection = await selectDevDatabase({
      configuredUrl: "mysql://x/y",
      forceEmbedded: false,
      probe: reachable,
    });
    expect(selection.kind).toBe("error");
  });

  it("starts the embedded Postgres when nothing is configured, even if a Postgres answers on localhost:5432", async () => {
    // A Postgres on the default port may be the main dev database or another
    // project's: never migrate or seed into it unless it is configured.
    const probe = mock(reachable);
    expect(
      await selectDevDatabase({
        configuredUrl: undefined,
        forceEmbedded: false,
        probe,
      }),
    ).toEqual({ kind: "embedded", reason: "not-configured" });
    expect(probe).not.toHaveBeenCalled();
  });

  it("--embedded-db forces the embedded Postgres without probing", async () => {
    const probe = mock(reachable);
    expect(
      await selectDevDatabase({
        configuredUrl: undefined,
        forceEmbedded: true,
        probe,
      }),
    ).toEqual({ kind: "embedded", reason: "forced" });
    expect(probe).not.toHaveBeenCalled();
  });

  it("--embedded-db conflicts with a configured URL", async () => {
    const selection = await selectDevDatabase({
      configuredUrl: "postgresql://u:p@h/d",
      forceEmbedded: true,
      probe: reachable,
    });
    expect(selection.kind).toBe("error");
  });
});

describe("postgresEndpoint / redactDatabaseUrl", () => {
  it("parses host and port, defaulting to 5432", () => {
    expect(postgresEndpoint({ url: "postgres://u:p@h:6000/d" })).toEqual({
      host: "h",
      port: 6000,
    });
    expect(postgresEndpoint({ url: "postgresql://u:p@h/d" })).toEqual({
      host: "h",
      port: 5432,
    });
    expect(postgresEndpoint({ url: "http://h" })).toBeUndefined();
    expect(postgresEndpoint({ url: "not a url" })).toBeUndefined();
  });

  it("hides the password", () => {
    expect(redactDatabaseUrl({ url: "postgresql://u:hunter2@h:5432/d" })).not.toContain(
      "hunter2",
    );
  });
});

describe("resolveDevDatabase", () => {
  const handle: EmbeddedPostgresHandle = {
    url: "postgresql://checkstack:checkstack@127.0.0.1:55555/checkstack",
    dataDir: "/plugin/.checkstack/dev-db",
    stop: async () => {},
  };

  it("does not start the embedded Postgres for a configured database", async () => {
    const startEmbedded = mock(async () => handle);
    const resolved = await resolveDevDatabase({
      selection: { kind: "configured", url: "postgresql://u:p@h/d" },
      dataDir: "/x",
      startEmbedded,
    });
    expect(resolved.url).toBe("postgresql://u:p@h/d");
    expect(resolved.embedded).toBeUndefined();
    expect(startEmbedded).not.toHaveBeenCalled();
  });

  it("starts the embedded Postgres in the data dir and says where the data is", async () => {
    const startEmbedded = mock(async () => handle);
    const resolved = await resolveDevDatabase({
      selection: { kind: "embedded", reason: "not-configured" },
      dataDir: "/plugin/.checkstack/dev-db",
      startEmbedded,
    });
    expect(startEmbedded).toHaveBeenCalledWith({
      dataDir: "/plugin/.checkstack/dev-db",
    });
    expect(resolved.url).toBe(handle.url);
    expect(resolved.embedded).toBe(handle);
    expect(resolved.description).toContain("/plugin/.checkstack/dev-db");
  });

  it("throws the selection's message for an error selection", async () => {
    await expect(
      resolveDevDatabase({
        selection: { kind: "error", message: "unreachable" },
        dataDir: "/x",
        startEmbedded: async () => handle,
      }),
    ).rejects.toThrow("unreachable");
  });
});

describe("probeTcp", () => {
  it("is true for a listening port and false for a closed one", async () => {
    const server = net.createServer();
    await new Promise<void>((resolve) =>
      server.listen(0, "127.0.0.1", () => resolve()),
    );
    const address = server.address();
    if (!address || typeof address === "string") throw new Error("no address");
    const open = `postgresql://u:p@127.0.0.1:${address.port}/d`;
    expect(await probeTcp({ url: open })).toBe(true);
    await new Promise<void>((resolve) => server.close(() => resolve()));
    expect(await probeTcp({ url: open, timeoutMs: 500 })).toBe(false);
  });

  it("is false for a URL that does not parse", async () => {
    expect(await probeTcp({ url: "nope" })).toBe(false);
  });
});

describe("the embedded Postgres", () => {
  it("runs in UTC, so column defaults agree with the dates the platform writes", () => {
    expect(EMBEDDED_POSTGRES_FLAGS.join(" ")).toContain("-c timezone=UTC");
  });

  it("says what to do when it does not start", () => {
    const busy = describeEmbeddedFailure({
      dataDir: "/p/.checkstack/dev-db",
      reason: "exited",
      log: 'FATAL:  lock file "postmaster.pid" already exists',
    });
    expect(busy).toContain("Another dev server already uses this directory");
    expect(busy).toContain("postmaster.pid");
    expect(
      describeEmbeddedFailure({ dataDir: "/p/db", reason: "exited", log: "" }),
    ).toContain("Delete /p/db to start with an empty database");
  });
});
