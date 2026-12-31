import { readFile } from "node:fs/promises";
import path from "node:path";
import { REPO_ROOT } from "./config.ts";
import { captureQa } from "./capture/qa-capture.ts";

/** Re-take the QA inventory against an instance held up with `SHOTS_SET=qa SHOTS_HOLD=1`. */
const hold = JSON.parse(
  await readFile(path.join(REPO_ROOT, ".screenshots", "hold.json"), "utf8"),
) as { databaseUrl: string };
await captureQa({ databaseUrl: hold.databaseUrl });
