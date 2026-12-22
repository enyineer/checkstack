import { describe, expect, test } from "bun:test";
import { Glob } from "bun";
import { join } from "node:path";

/**
 * A notification strategy that talks to a vendor over HTTP must pass the
 * vendor's rate-limit hint on as `retryAfterMs` (see `parseRetryAfter` in
 * `@checkstack/backend-api`); otherwise the queue retries a 429 on its generic
 * schedule, hammering a vendor that told us when to come back.
 *
 * Static scan (a runtime check would need a valid config and vendor stub per
 * strategy): every non-test source file under `plugins/notification-*-backend/src`
 * that issues an outbound HTTP call must mention `retryAfterMs`, i.e. it maps a
 * rate-limited response to the delivery result. A file with a new HTTP call and
 * no mapping fails here; add the mapping (never an allow-list entry) unless the
 * file only sends over a non-HTTP transport.
 */

const ROOT = join(import.meta.dir, "..");

/** An outbound HTTP call: raw fetch, the shared postJson, grammY's Bot, the Slack Web API helper. */
const HTTP_CALL = /\b(?:fetch|postJson|callSlackApi)\(|\bnew Bot\(|\bcreateBot\b/;

async function strategySourceFiles(): Promise<string[]> {
  const files: string[] = [];
  for (const pattern of [
    "plugins/notification-*-backend/src/**/*.ts",
    // What a plugin author starts from.
    "core/scripts/src/templates/families/notification-channel/backend/src/*.ts.hbs",
  ]) {
    for await (const path of new Glob(pattern).scan({ cwd: ROOT })) {
      if (/\.(?:it\.)?test\.ts(?:\.hbs)?$/.test(path)) continue;
      files.push(path);
    }
  }
  return files.sort();
}

describe("notification strategies honor the vendor's rate-limit hint", () => {
  test("every file that makes an HTTP call maps a rate limit to retryAfterMs", async () => {
    const offenders: string[] = [];
    let httpFiles = 0;
    for (const path of await strategySourceFiles()) {
      const source = await Bun.file(join(ROOT, path)).text();
      if (!HTTP_CALL.test(source)) continue;
      httpFiles += 1;
      if (!source.includes("retryAfterMs")) offenders.push(path);
    }
    // The scan must actually be looking at the strategies.
    expect(httpFiles).toBeGreaterThanOrEqual(8);
    expect(offenders, `HTTP strategies that never produce retryAfterMs on a 429:\n${offenders.join("\n")}`).toEqual([]);
  });

  test("every file that makes an HTTP call says whether a failure is worth repeating", async () => {
    // Without a `failure` kind the platform repeats a wrong token three times.
    const offenders: string[] = [];
    for (const path of await strategySourceFiles()) {
      const source = await Bun.file(join(ROOT, path)).text();
      if (HTTP_CALL.test(source) && !/\bfailure\b/.test(source)) offenders.push(path);
    }
    expect(offenders).toEqual([]);
  });
});
