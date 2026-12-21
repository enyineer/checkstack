import { readFile } from "node:fs/promises";
import path from "node:path";
import { REPO_ROOT } from "./config.ts";
import { seedQa } from "./seed/qa.ts";

/** Run the QA seed extension against a held instance (not idempotent: run once). */
const hold = JSON.parse(await readFile(path.join(REPO_ROOT, ".screenshots", "hold.json"), "utf8")) as { databaseUrl: string };
await seedQa({ databaseUrl: hold.databaseUrl });
