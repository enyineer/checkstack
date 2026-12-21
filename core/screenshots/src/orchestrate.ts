import { existsSync } from "node:fs";
import { mkdir, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import { PostgreSqlContainer } from "@testcontainers/postgresql";
import { bootBackend, bootSatellite } from "./boot.ts";
import { captureAll } from "./capture/capture.ts";
import { captureOncall } from "./capture/oncall-capture.ts";
import { captureRelease } from "./capture/release-capture.ts";
import { convertPngsToWebp } from "./capture/webp.ts";
import { OUT_DIR, REPO_ROOT } from "./config.ts";
import { seed } from "./seed/index.ts";
import { seedQa } from "./seed/qa.ts";
import { captureQa } from "./capture/qa-capture.ts";

/**
 * End-to-end screenshot pipeline:
 *   ephemeral Postgres -> boot backend (auto-migrates) -> seed demo world ->
 *   drive Chromium over every curated screen -> tear everything down.
 *
 * The database is a throwaway Testcontainers Postgres, fully isolated from the
 * developer's working database; shared redis is namespaced by the backend. The
 * only artifact left behind is the staged PNGs under `.screenshots/out/`.
 */

// Ryuk (the Testcontainers reaper) keeps a socket open that Bun does not
// `unref`, hanging teardown; we stop the container deterministically instead.
process.env.TESTCONTAINERS_RYUK_DISABLED = "true";

async function ensureFrontendBuilt(): Promise<void> {
  // ALWAYS rebuild by default: a stale `core/frontend/dist` is the classic way
  // to shoot yesterday's UI. Reuse the existing build only when explicitly
  // opted in (SHOTS_SKIP_BUILD=1) for fast local iteration.
  const dist = path.join(REPO_ROOT, "core", "frontend", "dist", "index.html");
  if (process.env.SHOTS_SKIP_BUILD === "1" && existsSync(dist)) {
    console.log("Reusing existing frontend build (SHOTS_SKIP_BUILD=1).");
    return;
  }
  console.log("Building frontend fresh (this is the current UI)...");
  const build = Bun.spawn({
    cmd: ["bun", "run", "--filter", "@checkstack/frontend", "build"],
    cwd: REPO_ROOT,
    stdio: ["inherit", "inherit", "inherit"],
  });
  const code = await build.exited;
  if (code !== 0) throw new Error(`Frontend build failed (exit ${code})`);
}

/** Where a held run records how to reach its database (see `SHOTS_HOLD`). */
const HOLD_FILE = path.join(REPO_ROOT, ".screenshots", "hold.json");

/** Resolve on SIGINT / SIGTERM, so a held run still tears everything down. */
function untilStopped(): Promise<void> {
  return new Promise((resolve) => {
    process.once("SIGINT", () => resolve());
    process.once("SIGTERM", () => resolve());
  });
}

async function main(): Promise<void> {
  await ensureFrontendBuilt();

  // SHOTS_DATABASE_URL: an EMPTY throwaway database you created (for example
  // in the dev compose Postgres) instead of a Testcontainers one.
  const external = process.env.SHOTS_DATABASE_URL;
  const container = external
    ? undefined
    : await (() => {
        console.log("Starting ephemeral Postgres...");
        return new PostgreSqlContainer("postgres:16-alpine")
          .withUsername("checkstack")
          .withPassword("checkstack")
          .withDatabase("checkstack")
          .start();
      })();
  const databaseUrl = external ?? container?.getConnectionUri();
  if (!databaseUrl) throw new Error("No database for the screenshot run");

  let backend: Awaited<ReturnType<typeof bootBackend>> | undefined;
  let upstream: { stop(): void } | undefined;
  let satelliteAgent: Awaited<ReturnType<typeof bootSatellite>> | undefined;
  try {
    console.log("Booting backend + running migrations...");
    backend = await bootBackend({ databaseUrl });

    console.log("Seeding demo world...");
    const onlyRelease = process.env.SHOTS_SET === "release";
    // SHOTS_SET=qa: the full pre-release visual QA inventory (see qa/).
    const qaSet = process.env.SHOTS_SET === "qa";
    const seeded = await seed({ databaseUrl, release: onlyRelease || qaSet });
    const { refs, satellite } = seeded;
    upstream = seeded.releaseHandle?.upstream;

    // SHOTS_SET=oncall: only the on-call handout shots, which need no satellite.
    const onlyOncall = process.env.SHOTS_SET === "oncall";

    if (qaSet) {
      console.log("  qa: extending the demo world...");
      await seedQa({ databaseUrl });
    }

    if (onlyRelease || qaSet) {
      // The release shots show the satellites page online: connect the agent.
      satelliteAgent = await bootSatellite({ credentials: satellite });
      await Bun.sleep(25_000);
    }

    if (process.env.SHOTS_HOLD === "1") {
      // Keep the seeded instance up so shots can be re-taken without
      // re-seeding: run `bun src/oncall-capture-cli.ts` against it.
      await mkdir(path.dirname(HOLD_FILE), { recursive: true });
      await writeFile(HOLD_FILE, JSON.stringify({ databaseUrl }));
      console.log(`Seeded and holding at ${HOLD_FILE}; stop with SIGTERM.`);
      await untilStopped();
      return;
    }

    if (qaSet) {
      console.log("Capturing the QA inventory...");
      await captureQa({ databaseUrl });
      return;
    }

    if (onlyRelease) {
      console.log("Capturing the release shots...");
      const { captured, failed } = await captureRelease();
      console.log(`\nDone: ${captured.length} captured, ${failed.length} failed`);
      if (failed.length > 0) console.log(`Failed: ${failed.join(", ")}`);
      return;
    }

    if (onlyOncall) {
      console.log("Capturing the on-call shots...");
      const { captured, failed } = await captureOncall({ databaseUrl });
      console.log(`\nDone: ${captured.length} captured, ${failed.length} failed`);
      if (failed.length > 0) console.log(`Failed: ${failed.join(", ")}`);
      return;
    }

    console.log("Connecting a satellite agent...");
    satelliteAgent = await bootSatellite({ credentials: satellite });
    // Give it time to authenticate and send its first heartbeat (15 s
    // interval), which is what reports the agent version to the list.
    await Bun.sleep(25_000);

    console.log("Capturing screenshots...");
    const { captured, failed } = await captureAll({ refs });

    console.log("Capturing the on-call shots...");
    await captureOncall({ databaseUrl });

    console.log("Converting to WEBP (marketing) alongside PNG (README)...");
    const { converted } = await convertPngsToWebp();

    console.log(
      `\nDone: ${captured.length} captured (${converted} webp), ${failed.length} failed -> ${OUT_DIR}`,
    );
    if (failed.length > 0) console.log(`Failed: ${failed.join(", ")}`);
  } finally {
    await rm(HOLD_FILE, { force: true });
    await satelliteAgent?.stop();
    upstream?.stop();
    await backend?.stop();
    if (container) {
      console.log("Stopping ephemeral Postgres...");
      await container.stop({ timeout: 0 });
    }
  }
}

await main();
