import { describe, expect, test } from "bun:test";
import {
  bunTestRuns,
  checkGatedTests,
  ciStepsOf,
  findTestGates,
  resolveGate,
  stepsSatisfying,
  type CiStep,
} from "./gated-tests-run-in-ci.logic";

describe("findTestGates", () => {
  test("finds conditional gates with their condition and line", () => {
    const source = [
      `import { describe } from "bun:test";`,
      `describe.skipIf(!process.env.CHECKSTACK_IT)("a", () => {`,
      `  it.if(Boolean(process.env.X))("b", () => {});`,
      `});`,
    ].join("\n");
    expect(findTestGates({ source })).toEqual([
      { line: 2, modifier: "skipIf", condition: "!process.env.CHECKSTACK_IT" },
      { line: 3, modifier: "if", condition: "Boolean(process.env.X)" },
    ]);
  });

  test("reports unconditional skip and todo", () => {
    const source = `test.skip("later", () => {});\nit.todo("someday");`;
    expect(findTestGates({ source })).toEqual([
      { line: 1, modifier: "skip", condition: null },
      { line: 2, modifier: "todo", condition: null },
    ]);
  });

  test("ignores gates inside comments and strings", () => {
    const source = [
      `// describe.skipIf(!x)("a", () => {});`,
      `/* it.skip("b") */`,
      `const fixture = "describe.skipIf(!y)(";`,
      "const t = `test.todo(\"c\")`;",
    ].join("\n");
    expect(findTestGates({ source })).toEqual([]);
  });
});

describe("resolveGate", () => {
  test("reads the protocol lane helper as its two env vars", () => {
    expect(
      resolveGate({ condition: `!isProtocolItEnabled()`, source: "" }),
    ).toEqual({
      envVars: ["CHECKSTACK_IT", "CHECKSTACK_IT_PROTOCOLS"],
      unknown: [],
    });
  });

  test("reads process.env, Bun.env and the shared helpers", () => {
    expect(
      resolveGate({
        condition: `!isLoadTestEnabled() || !process.env["A"] || Bun.env.B !== "1"`,
        source: "",
      }),
    ).toEqual({
      envVars: ["A", "B", "CHECKSTACK_IT", "CHECKSTACK_LOAD_TESTS"],
      unknown: [],
    });
  });

  test("inlines a local const built from env reads", () => {
    const source = `const E2E_ENABLED = process.env.CHECKSTACK_E2E_NETWORK === "1";`;
    expect(resolveGate({ condition: "!E2E_ENABLED", source })).toEqual({
      envVars: ["CHECKSTACK_E2E_NETWORK"],
      unknown: [],
    });
  });

  test("reports a host probe as unknown, by the name the gate uses", () => {
    const source = [
      `const dockerAvailable = docker(["info"]).ok;`,
      `const enabled = Boolean(process.env.CHECKSTACK_IT) && caps.netEgressRootless;`,
    ].join("\n");
    expect(
      resolveGate({ condition: "!process.env.CHECKSTACK_IT || !dockerAvailable", source }),
    ).toEqual({ envVars: ["CHECKSTACK_IT"], unknown: ["dockerAvailable"] });
    expect(resolveGate({ condition: "!enabled", source })).toEqual({
      envVars: ["CHECKSTACK_IT"],
      unknown: ["enabled"],
    });
  });
});

describe("bunTestRuns", () => {
  test("collects path filters and skips flags and their values", () => {
    expect(
      bunTestRuns({
        script: "bun test it.test 2>&1 | tee /tmp/out.txt",
      }),
    ).toEqual([["it.test"]]);
    expect(
      bunTestRuns({
        script: "bun --env-file=.env test --timeout 30000 a.test.ts \\\n  b.test.ts",
      }),
    ).toEqual([["a.test.ts", "b.test.ts"]]);
  });

  test("ignores `bun run test` and other bun commands", () => {
    expect(bunTestRuns({ script: "bun run test\nbun run scripts/x.ts test" })).toEqual([]);
  });
});

describe("ciStepsOf", () => {
  test("merges workflow, job and step env and reads each step's bun test runs", () => {
    const steps = ciStepsOf({
      workflowFile: "ci.yml",
      workflow: {
        env: { A: "1" },
        jobs: {
          integration: {
            env: { B: "1" },
            steps: [
              { uses: "actions/checkout@x" },
              { name: "Run", env: { C: 1 }, run: "bun test it.test" },
            ],
          },
        },
      },
    });
    expect(steps).toEqual([
      { label: "ci.yml > integration > step 1", env: { A: "1", B: "1" }, testRuns: [] },
      {
        label: "ci.yml > integration > Run",
        env: { A: "1", B: "1", C: "1" },
        testRuns: [["it.test"]],
      },
    ]);
  });
});

const integrationStep: CiStep = {
  label: "integration",
  env: { CHECKSTACK_IT: "1" },
  testRuns: [["it.test"]],
};
const networkStep: CiStep = {
  label: "network",
  env: { CHECKSTACK_E2E_NETWORK: "1" },
  testRuns: [["core/a/src/e2e.test.ts"]],
};

describe("stepsSatisfying", () => {
  test("needs every env var truthy and a bun test run covering the file", () => {
    const steps = [integrationStep, networkStep];
    expect(
      stepsSatisfying({ envVars: ["CHECKSTACK_IT"], file: "core/x/src/a.it.test.ts", steps }),
    ).toEqual([integrationStep]);
    expect(
      stepsSatisfying({ envVars: ["CHECKSTACK_IT"], file: "core/x/src/a.test.ts", steps }),
    ).toEqual([]);
    expect(
      stepsSatisfying({
        envVars: ["CHECKSTACK_IT", "CHECKSTACK_LOAD_TESTS"],
        file: "core/x/src/a.it.test.ts",
        steps,
      }),
    ).toEqual([]);
    expect(
      stepsSatisfying({
        envVars: ["CHECKSTACK_E2E_NETWORK"],
        file: "core/b/src/e2e.test.ts",
        steps,
      }),
    ).toEqual([]);
  });

  test("treats 0, false and empty as off", () => {
    const off: CiStep = { label: "off", env: { X: "0", Y: "false", Z: "" }, testRuns: [[]] };
    for (const name of ["X", "Y", "Z"]) {
      expect(stepsSatisfying({ envVars: [name], file: "a.test.ts", steps: [off] })).toEqual([]);
    }
  });
});

describe("checkGatedTests", () => {
  const steps = [integrationStep, networkStep];
  const check = (path: string, source: string) =>
    checkGatedTests({ files: [{ path, source }], steps }).map((v) => `${v.line}: ${v.message}`);

  test("passes an integration suite in a *.it.test.ts file", () => {
    expect(
      check("core/x/src/a.it.test.ts", `describe.skipIf(!isIntegrationEnabled())("a", () => {});`),
    ).toEqual([]);
  });

  test("passes a network e2e suite the CI step runs", () => {
    expect(
      check(
        "core/a/src/e2e.test.ts",
        `const E2E = process.env.CHECKSTACK_E2E_NETWORK === "1";\ndescribe.skipIf(!E2E)("a", () => {});`,
      ),
    ).toEqual([]);
  });

  test("fails an integration gate outside a *.it.test.ts file", () => {
    const [violation] = check(
      "core/x/src/a.test.ts",
      `describe.skipIf(!isIntegrationEnabled())("a", () => {});`,
    );
    expect(violation).toContain("not named *.it.test.ts");
  });

  test("fails a network gate on a file the CI step does not run", () => {
    const [violation] = check(
      "core/b/src/other-e2e.test.ts",
      `describe.skipIf(process.env.CHECKSTACK_E2E_NETWORK !== "1")("a", () => {});`,
    );
    expect(violation).toContain("no CI step sets CHECKSTACK_E2E_NETWORK");
  });

  test("fails an env gate no CI step sets", () => {
    const [violation] = check(
      "core/x/src/a.it.test.ts",
      `describe.skipIf(!process.env.CHECKSTACK_IT || !process.env.SOME_TOKEN)("a", () => {});`,
    );
    expect(violation).toContain("no CI step sets CHECKSTACK_IT + SOME_TOKEN");
  });

  test("fails a host probe and a gate without env vars", () => {
    expect(
      check(
        "core/x/src/a.test.ts",
        `const isLfsPointer = svg.startsWith("version");\ndescribe.skipIf(isLfsPointer)("a", () => {});`,
      )[0],
    ).toContain("`isLfsPointer`, which is not an env lane");
    expect(check("core/x/src/a.test.ts", `describe.if(true)("a", () => {});`)[0]).toContain(
      "reads no env var",
    );
  });

  test("fails an unconditional skip or todo", () => {
    expect(check("core/x/src/a.test.ts", `it.skip("a", () => {});\ntest.todo("b");`)).toEqual([
      expect.stringContaining("1: unconditional .skip()"),
      expect.stringContaining("2: unconditional .todo()"),
    ]);
  });
});
