import { describe, expect, it } from "bun:test";
import { readFileSync } from "node:fs";
import path from "node:path";
import { buildVerdaccioConfig } from "../core/create-checkstack-plugin/src/local-registry";

/**
 * Both local npm registries used by the plugin-install tests (the one CI
 * boots in pr-checks.yml and the one the tests boot themselves) must tolerate
 * transient npm errors. Verdaccio's defaults take the uplink offline for five
 * minutes after two failures, which turned one npm blip into a failed run.
 */
const REQUIRED = ["max_fails: 20", "fail_timeout: 5s", "timeout: 60s"];

describe("verdaccio uplink tolerance", () => {
  it("the CI registry tolerates transient npm errors", () => {
    const workflow = readFileSync(
      path.join(import.meta.dir, "..", ".github/workflows/pr-checks.yml"),
      "utf8",
    );
    const uplink = workflow.slice(workflow.indexOf("uplinks:"), workflow.indexOf("packages:", workflow.indexOf("uplinks:")));
    for (const line of REQUIRED) expect(uplink).toContain(line);
  });

  it("the test-owned registry tolerates transient npm errors", () => {
    const yaml = buildVerdaccioConfig({ storageDir: "/tmp/x" });
    for (const line of REQUIRED) expect(yaml).toContain(line);
  });
});
