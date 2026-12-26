import { readFile } from "node:fs/promises";
import path from "node:path";
import { REPO_ROOT } from "./config.ts";
import { captureOncall } from "./capture/oncall-capture.ts";

/**
 * Re-take the on-call shots against an instance held up by
 * `SHOTS_HOLD=1 SHOTS_SET=oncall bun run screenshots` (it records its database
 * in `.screenshots/hold.json`). Faster than a full run: nothing is re-seeded.
 */
const hold = JSON.parse(
  await readFile(path.join(REPO_ROOT, ".screenshots", "hold.json"), "utf8"),
) as { databaseUrl: string };

const { captured, failed } = await captureOncall({
  databaseUrl: hold.databaseUrl,
});
console.log(`\nDone: ${captured.length} captured, ${failed.length} failed`);
if (failed.length > 0) console.log(`Failed: ${failed.join(", ")}`);
if (failed.length > 0) process.exitCode = 1;
