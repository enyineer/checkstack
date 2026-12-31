import { afterAll, beforeAll, describe, expect, it } from "bun:test";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { createProcessErrorHandlers, isBrokenConnection } from "./process-errors";

const withCode = (code: string) => Object.assign(new Error("broken"), { code });

describe("createProcessErrorHandlers", () => {
  function setup() {
    const logged: string[] = [];
    let fatal = 0;
    let time = 0;
    const handlers = createProcessErrorHandlers({
      logger: { error: (message) => logged.push(message) },
      onFatal: () => {
        fatal += 1;
      },
      now: () => time,
    });
    return {
      ...handlers,
      logged,
      fatal: () => fatal,
      advance: (ms: number) => {
        time += ms;
      },
    };
  }

  it("logs a rejection with its stack and goes on", () => {
    const { unhandledRejection, logged, fatal } = setup();
    unhandledRejection(new Error("forgotten", { cause: new Error("the reason") }));
    unhandledRejection("just text");
    unhandledRejection(undefined);
    expect(fatal()).toBe(0);
    expect(logged).toHaveLength(3);
    expect(logged[0]).toContain("forgotten");
    expect(logged[0]).toContain("process-errors.test.ts");
    expect(logged[0]).toContain("Caused by: the reason");
    expect(logged[1]).toContain("just text");
  });

  it("goes on after a broken connection and shuts down once after anything else", () => {
    const { uncaughtException, logged, fatal } = setup();
    for (const code of ["ECONNRESET", "EPIPE", "ERR_TLS_CERT_ALTNAME_INVALID"]) {
      uncaughtException(withCode(code));
    }
    expect(fatal()).toBe(0);
    uncaughtException(new TypeError("x is undefined"));
    uncaughtException(new TypeError("y is undefined"));
    expect(fatal()).toBe(1);
    expect(logged.at(-1)).toContain("y is undefined");
  });

  it("does not write the same report over and over", () => {
    const { uncaughtException, logged, advance } = setup();
    const error = withCode("EPIPE");
    for (let i = 0; i < 100; i++) uncaughtException(error);
    expect(logged).toHaveLength(1);
    advance(10_000);
    uncaughtException(error);
    expect(logged).toHaveLength(2);
  });

  it("knows a broken connection only by its code", () => {
    expect(isBrokenConnection(withCode("ECONNRESET"))).toBe(true);
    expect(isBrokenConnection(withCode("ERR_INVALID_ARG_TYPE"))).toBe(false);
    expect(isBrokenConnection(new Error("ECONNRESET"))).toBe(false);
    expect(isBrokenConnection(null)).toBe(false);
  });
});

describe("a process with the handlers installed", () => {
  let dir = "";
  beforeAll(async () => {
    dir = await mkdtemp(path.join(tmpdir(), "process-errors-"));
  });
  afterAll(async () => {
    await rm(dir, { recursive: true, force: true });
  });

  async function run(name: string, trigger: string) {
    const file = path.join(dir, `${name}.ts`);
    await writeFile(
      file,
      `import { EventEmitter } from "node:events";
import { installProcessErrorHandlers } from ${JSON.stringify(path.join(import.meta.dir, "process-errors.ts"))};
installProcessErrorHandlers({
  logger: { error: (message) => console.log(message) },
  onFatal: () => process.exit(7),
});
setTimeout(() => { console.log("still running"); process.exit(0); }, 150);
${trigger}
`,
    );
    const child = Bun.spawn([process.execPath, file], { stdout: "pipe", stderr: "pipe" });
    const output = await new Response(child.stdout).text();
    return { code: await child.exited, output };
  }

  it("survives a forgotten catch and a socket error, and ends on a defect", async () => {
    const rejection = await run("rejection", `void Promise.reject(new Error("forgotten"));`);
    expect(rejection).toMatchObject({ code: 0 });
    expect(rejection.output).toContain("forgotten");
    expect(rejection.output).toContain("still running");

    const socket = await run(
      "socket",
      `setTimeout(() => new EventEmitter().emit("error", Object.assign(new Error("gone"), { code: "ECONNRESET" })), 1);`,
    );
    expect(socket).toMatchObject({ code: 0 });
    expect(socket.output).toContain("still running");

    const defect = await run("defect", `setTimeout(() => { throw new TypeError("a defect"); }, 1);`);
    expect(defect).toMatchObject({ code: 7 });
    expect(defect.output).toContain("a defect");
  });
});
