import { describe, it, expect } from "bun:test";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import {
  parseDevArgs,
  validatePluginPackageJson,
  resolveBackendEntry,
  readOrCreateDevKey,
  resolveDevTarget,
  restartsBackend,
  watchedDirs,
  buildBackendChildEnv,
  createDebouncedWatcher,
  type TimerHandle,
} from "./dev-internals";

// ─────────────────────────────────────────────────────────────────────
// parseDevArgs
// ─────────────────────────────────────────────────────────────────────

describe("parseDevArgs", () => {
  it("uses sensible defaults when no flags or env are set", () => {
    const args = parseDevArgs({ raw: [], env: {}, cwd: "/some/where" });
    expect(args).toEqual({
      cwd: "/some/where",
      port: 3000,
      frontendPort: 5173,
      databaseUrl: undefined,
      embeddedDb: false,
      dbDir: undefined,
      persona: "admin",
      watch: true,
      showHelp: false,
      errors: [],
    });
  });

  it("reads PORT, FRONTEND_PORT, DATABASE_URL from env when present", () => {
    const args = parseDevArgs({
      raw: [],
      env: {
        PORT: "4001",
        FRONTEND_PORT: "5500",
        DATABASE_URL: "postgresql://other:host/db",
      },
      cwd: "/x",
    });
    expect(args.port).toBe(4001);
    expect(args.frontendPort).toBe(5500);
    expect(args.databaseUrl).toBe("postgresql://other:host/db");
  });

  it("CLI flags override env defaults", () => {
    const args = parseDevArgs({
      raw: [
        "--port",
        "4002",
        "--frontend-port",
        "5174",
        "--db-url",
        "postgres://override",
      ],
      env: {
        PORT: "4001",
        FRONTEND_PORT: "5500",
        DATABASE_URL: "postgresql://other:host/db",
      },
      cwd: "/x",
    });
    expect(args.port).toBe(4002);
    expect(args.frontendPort).toBe(5174);
    expect(args.databaseUrl).toBe("postgres://override");
  });

  it("--as selects a persona; admin is the default", () => {
    expect(parseDevArgs({ raw: [], env: {}, cwd: "/x" }).persona).toBe("admin");
    for (const persona of ["admin", "editor", "viewer", "guest"] as const) {
      const args = parseDevArgs({ raw: ["--as", persona], env: {}, cwd: "/x" });
      expect(args.persona).toBe(persona);
      expect(args.errors).toEqual([]);
    }
  });

  it("--as rejects an unknown persona with the valid list", () => {
    const args = parseDevArgs({ raw: ["--as", "root"], env: {}, cwd: "/x" });
    expect(args.persona).toBe("admin");
    expect(args.errors).toHaveLength(1);
    expect(args.errors[0]).toContain("admin, editor, viewer, guest");
    expect(args.errors[0]).toContain('"root"');
  });

  it("--as without a value is an error, not a silent admin", () => {
    const args = parseDevArgs({ raw: ["--as"], env: {}, cwd: "/x" });
    expect(args.errors).toHaveLength(1);
  });

  it("reads the default persona from CHECKSTACK_DEV_PERSONA; --as wins", () => {
    expect(
      parseDevArgs({ raw: [], env: { CHECKSTACK_DEV_PERSONA: "viewer" }, cwd: "/x" })
        .persona,
    ).toBe("viewer");
    expect(
      parseDevArgs({
        raw: ["--as", "guest"],
        env: { CHECKSTACK_DEV_PERSONA: "viewer" },
        cwd: "/x",
      }).persona,
    ).toBe("guest");
  });

  it("--embedded-db and --db-dir are parsed", () => {
    const args = parseDevArgs({
      raw: ["--embedded-db", "--db-dir", "./pg"],
      env: {},
      cwd: "/x",
    });
    expect(args.embeddedDb).toBe(true);
    expect(path.isAbsolute(args.dbDir ?? "")).toBe(true);
  });

  it("treats an empty DATABASE_URL as not configured", () => {
    expect(
      parseDevArgs({ raw: [], env: { DATABASE_URL: "" }, cwd: "/x" }).databaseUrl,
    ).toBeUndefined();
  });

  it("--cwd resolves relative paths against process.cwd()", () => {
    const args = parseDevArgs({
      raw: ["--cwd", "./plugin"],
      env: {},
      cwd: "/initial",
    });
    // path.resolve uses real cwd; just verify --cwd flag was honored
    expect(path.isAbsolute(args.cwd)).toBe(true);
    expect(args.cwd.endsWith("/plugin")).toBe(true);
  });

  it("--no-watch disables watching", () => {
    const args = parseDevArgs({ raw: ["--no-watch"], env: {}, cwd: "/x" });
    expect(args.watch).toBe(false);
  });

  it("--help and -h both flip showHelp", () => {
    expect(
      parseDevArgs({ raw: ["--help"], env: {}, cwd: "/x" }).showHelp,
    ).toBe(true);
    expect(parseDevArgs({ raw: ["-h"], env: {}, cwd: "/x" }).showHelp).toBe(
      true,
    );
  });

  it("ignores unknown flags rather than throwing", () => {
    const args = parseDevArgs({
      raw: ["--unknown", "--port", "9000"],
      env: {},
      cwd: "/x",
    });
    expect(args.port).toBe(9000);
  });
});

// ─────────────────────────────────────────────────────────────────────
// validatePluginPackageJson
// ─────────────────────────────────────────────────────────────────────

describe("validatePluginPackageJson", () => {
  const validPkg = {
    name: "@my-org/widget-backend",
    version: "1.0.0",
    description: "Test plugin",
    author: "Tester",
    license: "Elastic-2.0",
    checkstack: { type: "backend", pluginId: "widget" },
  };

  it("returns ok with parsed metadata for a valid package.json", () => {
    const result = validatePluginPackageJson({
      cwd: "/cwd",
      readFile: () => JSON.stringify(validPkg),
      exists: () => true,
    });
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.metadata.name).toBe("@my-org/widget-backend");
      expect(result.metadata.checkstack.pluginId).toBe("widget");
    }
  });

  it("returns missingPackageJson when no package.json on disk", () => {
    const result = validatePluginPackageJson({
      cwd: "/cwd",
      readFile: () => {
        throw new Error("should not be called");
      },
      exists: () => false,
    });
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect("missingPackageJson" in result).toBe(true);
    }
  });

  it("returns issues with field paths when validation fails", () => {
    // Strip required fields
    const broken = { ...validPkg, description: "", license: "" };
    const result = validatePluginPackageJson({
      cwd: "/cwd",
      readFile: () => JSON.stringify(broken),
      exists: () => true,
    });
    expect(result.ok).toBe(false);
    if (!result.ok && "issues" in result) {
      const all = result.issues.join("\n");
      expect(all).toContain("description");
      expect(all).toContain("license");
    }
  });

  it("issues field paths are dot-joined and not empty", () => {
    const missingCheckstack = {
      ...validPkg,
      checkstack: { type: "backend" }, // pluginId missing → wait, pluginId is optional
    };
    // Force a real failure: invalid type
    const trulyBroken = {
      ...validPkg,
      checkstack: { type: "invalid-type" },
    };
    void missingCheckstack;
    const result = validatePluginPackageJson({
      cwd: "/cwd",
      readFile: () => JSON.stringify(trulyBroken),
      exists: () => true,
    });
    expect(result.ok).toBe(false);
    if (!result.ok && "issues" in result) {
      expect(result.issues.length).toBeGreaterThan(0);
      for (const issue of result.issues) {
        expect(issue.includes(":")).toBe(true);
      }
    }
  });
});

// ─────────────────────────────────────────────────────────────────────
// resolveBackendEntry
// ─────────────────────────────────────────────────────────────────────

describe("resolveBackendEntry", () => {
  it("resolves to <pkgDir>/<main> when @checkstack/backend is installed", () => {
    const pkgJsonPath = "/cwd/node_modules/@checkstack/backend/package.json";
    const entry = resolveBackendEntry({
      fromCwd: "/cwd",
      fallbackDir: "/dev-server",
      resolveFrom: (_, req) =>
        req === "@checkstack/backend/package.json" ? pkgJsonPath : undefined,
      readFile: () =>
        JSON.stringify({
          name: "@checkstack/backend",
          main: "src/index.ts",
        }),
    });
    expect(entry).toBe("/cwd/node_modules/@checkstack/backend/src/index.ts");
  });

  it("finds the dev server's own copy when the plugin does not depend on it", () => {
    const entry = resolveBackendEntry({
      fromCwd: "/cwd",
      fallbackDir: "/dev-server",
      resolveFrom: (from) =>
        from.startsWith("/dev-server") ? "/store/backend/package.json" : undefined,
      readFile: () => JSON.stringify({ name: "@checkstack/backend" }),
    });
    expect(entry).toBe("/store/backend/src/index.ts");
  });

  it("falls back to src/index.ts when no main field", () => {
    const entry = resolveBackendEntry({
      fromCwd: "/cwd",
      fallbackDir: "/dev-server",
      resolveFrom: () => "/x/package.json",
      readFile: () => JSON.stringify({ name: "@checkstack/backend" }),
    });
    expect(entry).toBe("/x/src/index.ts");
  });

  it("returns undefined when @checkstack/backend isn't installed", () => {
    const entry = resolveBackendEntry({
      fromCwd: "/cwd",
      fallbackDir: "/dev-server",
      resolveFrom: () => undefined,
    });
    expect(entry).toBeUndefined();
  });

  it("returns undefined when package.json fails to parse", () => {
    const entry = resolveBackendEntry({
      fromCwd: "/cwd",
      fallbackDir: "/dev-server",
      resolveFrom: () => "/x/package.json",
      readFile: () => "not-json",
    });
    expect(entry).toBeUndefined();
  });
});

// ─────────────────────────────────────────────────────────────────────
// resolveDevTarget / watchedDirs
// ─────────────────────────────────────────────────────────────────────

const TRIO: Record<string, unknown> = {
  "/p/widget-common/package.json": {
    name: "@a/widget-common",
    checkstack: { type: "common" },
  },
  "/p/widget-frontend/package.json": {
    name: "@a/widget-frontend",
    checkstack: { type: "frontend" },
  },
  "/p/widget-backend/package.json": {
    name: "@a/widget-backend",
    checkstack: {
      type: "backend",
      bundle: ["@a/widget-common", "@a/widget-frontend"],
    },
  },
};
const trioDirs = ["/p/widget-common", "/p/widget-frontend", "/p/widget-backend"];
const readTrio = (file: string): string => {
  if (!(file in TRIO)) throw new Error(`ENOENT ${file}`);
  return JSON.stringify(TRIO[file]);
};

describe("resolveDevTarget", () => {
  const target = (cwd: string) =>
    resolveDevTarget({ cwd, siblingDirs: trioDirs, readFile: readTrio });

  it("runs the package that bundles the one it was started from", () => {
    expect(target("/p/widget-frontend")).toBe("/p/widget-backend");
    expect(target("/p/widget-common")).toBe("/p/widget-backend");
    expect(target("/p/widget-backend")).toBe("/p/widget-backend");
  });

  it("runs a frontend nobody bundles, and a directory it cannot read, as they are", () => {
    expect(
      resolveDevTarget({
        cwd: "/p/widget-frontend",
        siblingDirs: [],
        readFile: readTrio,
      }),
    ).toBe("/p/widget-frontend");
    expect(target("/nowhere")).toBe("/nowhere");
  });
});

describe("watchedDirs", () => {
  it("covers the sources and migrations of the plugin and of its bundled common package", () => {
    const present = new Set([
      ...Object.keys(TRIO),
      "/p/widget-backend/src",
      "/p/widget-backend/drizzle",
      "/p/widget-common/src",
      "/p/widget-frontend/src",
    ]);
    expect(
      watchedDirs({
        pluginDir: "/p/widget-backend",
        bundle: ["@a/widget-common", "@a/widget-frontend"],
        siblingDirs: trioDirs,
        readFile: readTrio,
        exists: (file) => present.has(file),
      }),
    ).toEqual([
      "/p/widget-backend/src",
      "/p/widget-backend/drizzle",
      "/p/widget-common/src",
    ]);
  });
});

describe("restartsBackend", () => {
  it("is true for what the backend runs and false for the rest", () => {
    for (const filename of ["backend/router.ts", "common/access.ts", "index.ts", "0001_x.sql"]) {
      expect(restartsBackend({ filename })).toBe(true);
    }
    for (const filename of [
      "frontend/components/Page.tsx",
      "backend/router.test.ts",
      "backend/.router.ts.swp",
      "backend/router.ts~",
    ]) {
      expect(restartsBackend({ filename })).toBe(false);
    }
  });
});

describe("readOrCreateDevKey", () => {
  const withDir = (run: (file: string) => void) => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "dev-key-"));
    try {
      run(path.join(dir, ".checkstack", "dev-key"));
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  };

  it("creates a 32-byte key once, private and out of version control", () => {
    withDir((file) => {
      const key = readOrCreateDevKey({ file });
      expect(key).toMatch(/^[0-9a-f]{64}$/);
      expect(readOrCreateDevKey({ file })).toBe(key);
      expect(fs.statSync(file).mode & 0o777).toBe(0o600);
      expect(
        fs.readFileSync(path.join(path.dirname(file), ".gitignore"), "utf8"),
      ).toBe("*\n");
    });
  });

  it("refuses a damaged key instead of silently replacing it", () => {
    withDir((file) => {
      readOrCreateDevKey({ file });
      fs.writeFileSync(file, "short");
      expect(() => readOrCreateDevKey({ file })).toThrow(/dev-key does not hold a valid/);
    });
  });
});

// ─────────────────────────────────────────────────────────────────────
// buildBackendChildEnv
// ─────────────────────────────────────────────────────────────────────

describe("buildBackendChildEnv", () => {
  const args = {
    cwd: "/plugin/cwd",
    port: 4001,
    frontendPort: 5174,
    databaseUrl: undefined,
    embeddedDb: false,
    dbDir: undefined,
    persona: "admin" as const,
    watch: true,
    showHelp: false,
    errors: [],
  };
  const databaseUrl = "postgresql://x:y@localhost/z";
  const devKey = () => "generated-key";

  it("sets the three dev-mode env vars and primary HTTP config", () => {
    const env = buildBackendChildEnv({
      devKey,
      args,
      databaseUrl,
      parentEnv: {},
      extraPluginPaths: ["/a/path", "/b/path"],
    });
    expect(env.CHECKSTACK_DEV_PLUGIN_PATH).toBe("/plugin/cwd");
    expect(env.CHECKSTACK_DEV_AUTH).toBe("true");
    expect(env.CHECKSTACK_DEV_EXTRA_PLUGIN_PATHS).toBe(
      JSON.stringify(["/a/path", "/b/path"]),
    );
    expect(env.PORT).toBe("4001");
    expect(env.DATABASE_URL).toBe("postgresql://x:y@localhost/z");
    expect(env.BASE_URL).toBe("http://localhost:5174");
    expect(env.INTERNAL_URL).toBe("http://localhost:4001");
    expect(env.AUTH_SECRET).toBe("checkstack-dev-secret");
    expect(env.NODE_ENV).toBe("development");
  });

  it("supplies a dev BETTER_AUTH_SECRET (the auth plugin needs one) unless the parent has one", () => {
    const fallback = buildBackendChildEnv({
      devKey,
      args,
      databaseUrl,
      parentEnv: {},
      extraPluginPaths: [],
    });
    expect((fallback.BETTER_AUTH_SECRET ?? "").length).toBeGreaterThanOrEqual(
      32,
    );
    const real = buildBackendChildEnv({
      devKey,
      args,
      databaseUrl,
      parentEnv: { BETTER_AUTH_SECRET: "real-secret" },
      extraPluginPaths: [],
    });
    expect(real.BETTER_AUTH_SECRET).toBe("real-secret");
  });

  it("supplies the generated encryption key only when none is configured", () => {
    const base = { args, databaseUrl, extraPluginPaths: [] };
    // An empty value is what an unset variable in a compose file becomes.
    for (const parentEnv of [{}, { ENCRYPTION_MASTER_KEY: "" }]) {
      expect(
        buildBackendChildEnv({ ...base, devKey, parentEnv }).ENCRYPTION_MASTER_KEY,
      ).toBe("generated-key");
    }
    expect(
      buildBackendChildEnv({
        ...base,
        parentEnv: { ENCRYPTION_MASTER_KEY: "configured" },
        devKey: () => {
          throw new Error("must not generate a key");
        },
      }).ENCRYPTION_MASTER_KEY,
    ).toBe("configured");
  });

  it("does not report usage from a development instance", () => {
    const env = buildBackendChildEnv({
      devKey,
      args,
      databaseUrl,
      parentEnv: {},
      extraPluginPaths: [],
    });
    expect(env.CHECKSTACK_USAGE_REPORTING).toBe("off");
  });

  it("hands the chosen persona to the backend", () => {
    const env = buildBackendChildEnv({
      devKey,
      args: { ...args, persona: "editor" },
      databaseUrl,
      parentEnv: {},
      extraPluginPaths: [],
    });
    expect(env.CHECKSTACK_DEV_PERSONA).toBe("editor");
  });

  it("inherits parent env (e.g. PATH) without dropping it", () => {
    const env = buildBackendChildEnv({
      devKey,
      args,
      databaseUrl,
      parentEnv: { PATH: "/usr/bin:/bin", HOME: "/home/test" },
      extraPluginPaths: [],
    });
    expect(env.PATH).toBe("/usr/bin:/bin");
    expect(env.HOME).toBe("/home/test");
  });

  it("points BASE_URL at the page the author opens", () => {
    // CORS and the auth trusted origin derive from BASE_URL, so a custom
    // --frontend-port must be the app origin or the browser is refused.
    const env = buildBackendChildEnv({
      devKey,
      args,
      databaseUrl,
      parentEnv: {},
      extraPluginPaths: [],
    });
    expect(env.BASE_URL).toBe("http://localhost:5174");
    expect(env.INTERNAL_URL).toBe("http://localhost:4001");
  });

  it("respects parent BASE_URL / AUTH_SECRET / NODE_ENV when set", () => {
    const env = buildBackendChildEnv({
      devKey,
      args,
      databaseUrl,
      parentEnv: {
        BASE_URL: "http://custom.local",
        AUTH_SECRET: "user-secret",
        NODE_ENV: "test",
      },
      extraPluginPaths: [],
    });
    expect(env.BASE_URL).toBe("http://custom.local");
    expect(env.AUTH_SECRET).toBe("user-secret");
    expect(env.NODE_ENV).toBe("test");
  });

  it("CHECKSTACK_DEV_EXTRA_PLUGIN_PATHS is valid JSON for an empty list", () => {
    const env = buildBackendChildEnv({
      devKey,
      args,
      databaseUrl,
      parentEnv: {},
      extraPluginPaths: [],
    });
    const parsed = JSON.parse(env.CHECKSTACK_DEV_EXTRA_PLUGIN_PATHS as string);
    expect(parsed).toEqual([]);
  });
});

// ─────────────────────────────────────────────────────────────────────
// createDebouncedWatcher
// ─────────────────────────────────────────────────────────────────────

describe("createDebouncedWatcher", () => {
  /**
   * Tiny synthetic timer harness. Lets us drive setTimeout callbacks
   * synchronously inside tests without `await new Promise(setTimeout)`
   * games. Each scheduled callback gets a numeric handle; `tick()`
   * fires every callback whose deadline has passed.
   */
  function makeFakeClock() {
    interface ScheduledTimer {
      handle: number;
      fireAt: number;
      fn: () => void;
    }
    const scheduled = new Map<number, ScheduledTimer>();
    let now = 0;
    let nextHandle = 1;
    return {
      setTimer: (fn: () => void, ms: number): TimerHandle => {
        const handle = nextHandle++;
        scheduled.set(handle, { handle, fireAt: now + ms, fn });
        return handle;
      },
      clearTimer: (h: TimerHandle) => {
        scheduled.delete(h as number);
      },
      advance: (ms: number) => {
        now += ms;
        const due = [...scheduled.values()]
          .filter((t) => t.fireAt <= now)
          .toSorted((a, b) => a.fireAt - b.fireAt);
        for (const t of due) {
          scheduled.delete(t.handle);
          t.fn();
        }
      },
      pendingCount: () => scheduled.size,
    };
  }

  it("calls onTrigger once after the debounce window for a single feed", () => {
    let triggers = 0;
    const clock = makeFakeClock();
    const w = createDebouncedWatcher({
      onTrigger: () => triggers++,
      delayMs: 150,
      setTimer: clock.setTimer,
      clearTimer: clock.clearTimer,
    });

    w.feed("index.ts");
    expect(triggers).toBe(0);
    expect(clock.pendingCount()).toBe(1);
    clock.advance(150);
    expect(triggers).toBe(1);
    expect(clock.pendingCount()).toBe(0);
  });

  it("coalesces a burst of feeds into one trigger", () => {
    let triggers = 0;
    const clock = makeFakeClock();
    const w = createDebouncedWatcher({
      onTrigger: () => triggers++,
      delayMs: 150,
      setTimer: clock.setTimer,
      clearTimer: clock.clearTimer,
    });

    // Burst: 5 events well within the debounce window
    w.feed("a.ts");
    clock.advance(20);
    w.feed("b.ts");
    clock.advance(20);
    w.feed("c.ts");
    clock.advance(20);
    w.feed("d.ts");
    clock.advance(20);
    w.feed("e.ts");
    expect(triggers).toBe(0);
    // Each feed cancelled the previous timer; only the last is pending
    expect(clock.pendingCount()).toBe(1);

    // Now let the window elapse from the last feed
    clock.advance(150);
    expect(triggers).toBe(1);
  });

  it("two well-separated feeds trigger twice", () => {
    let triggers = 0;
    const clock = makeFakeClock();
    const w = createDebouncedWatcher({
      onTrigger: () => triggers++,
      delayMs: 150,
      setTimer: clock.setTimer,
      clearTimer: clock.clearTimer,
    });

    w.feed("a.ts");
    clock.advance(150);
    expect(triggers).toBe(1);
    w.feed("b.ts");
    clock.advance(150);
    expect(triggers).toBe(2);
  });

  it("ignores undefined filenames", () => {
    let triggers = 0;
    const clock = makeFakeClock();
    const w = createDebouncedWatcher({
      onTrigger: () => triggers++,
      setTimer: clock.setTimer,
      clearTimer: clock.clearTimer,
    });
    w.feed(undefined);
    expect(clock.pendingCount()).toBe(0);
  });

  it("ignores tilde-suffixed editor swap files", () => {
    let triggers = 0;
    const clock = makeFakeClock();
    const w = createDebouncedWatcher({
      onTrigger: () => triggers++,
      setTimer: clock.setTimer,
      clearTimer: clock.clearTimer,
    });
    w.feed("index.ts~");
    expect(clock.pendingCount()).toBe(0);
    clock.advance(1000);
    expect(triggers).toBe(0);
  });

  it("ignores dotfiles", () => {
    let triggers = 0;
    const clock = makeFakeClock();
    const w = createDebouncedWatcher({
      onTrigger: () => triggers++,
      setTimer: clock.setTimer,
      clearTimer: clock.clearTimer,
    });
    w.feed(".#index.ts");
    expect(clock.pendingCount()).toBe(0);
    clock.advance(1000);
    expect(triggers).toBe(0);
  });

  it("dotfile in the middle of a burst does not break the debounce of real edits", () => {
    let triggers = 0;
    const clock = makeFakeClock();
    const w = createDebouncedWatcher({
      onTrigger: () => triggers++,
      delayMs: 150,
      setTimer: clock.setTimer,
      clearTimer: clock.clearTimer,
    });
    w.feed("a.ts");
    clock.advance(50);
    w.feed(".swp");
    clock.advance(50);
    w.feed("b.ts");
    clock.advance(150);
    expect(triggers).toBe(1);
  });
});
