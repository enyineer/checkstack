#!/usr/bin/env bun
/**
 * Compare the Chromium pinned in the browser image Dockerfiles with the newest
 * build Debian offers (see `chromium-pin.logic.ts` for why this is a script and
 * not a Renovate rule).
 *
 *   bun run scripts/check-chromium-pin.ts            report; exit 1 when the pin is stale
 *   bun run scripts/check-chromium-pin.ts --write    rewrite the pins and the changeset
 *
 * Needs `xz` on PATH (the Debian security suite publishes Packages.xz only).
 * An archive that cannot be read, or one with no common build, FAILS the run:
 * silence would hide the very staleness this exists to catch.
 */
import { appendFileSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import {
  CHROMIUM_ARCHES,
  CHROMIUM_DOCKERFILES,
  CHROMIUM_INDEXES,
  chromiumChangeset,
  chromiumVersionsIn,
  newestInstallableChromium,
  readPinnedChromium,
  writePinnedChromium,
} from "./chromium-pin.logic";

const ROOT = path.join(import.meta.dir, "..");

async function fetchIndex({ url }: { url: string }): Promise<string> {
  const response = await fetch(url);
  if (!response.ok) {
    throw new Error(`GET ${url} answered ${response.status}`);
  }
  const compressed = new Uint8Array(await response.arrayBuffer());
  const proc = Bun.spawn({
    cmd: ["xz", "-dc"],
    stdin: new Blob([compressed]),
    stdout: "pipe",
    stderr: "pipe",
  });
  const [text, stderr, code] = await Promise.all([
    new Response(proc.stdout).text(),
    new Response(proc.stderr).text(),
    proc.exited,
  ]);
  if (code !== 0) throw new Error(`xz could not read ${url}: ${stderr.trim()}`);
  return text;
}

async function newestOnArchive(): Promise<string> {
  const versionsByArch: Record<string, string[]> = {};
  for (const arch of CHROMIUM_ARCHES) {
    const found: string[] = [];
    for (const { base, suite } of CHROMIUM_INDEXES) {
      const url = `${base}/dists/${suite}/main/binary-${arch}/Packages.xz`;
      found.push(...chromiumVersionsIn({ index: await fetchIndex({ url }) }));
    }
    if (found.length === 0) throw new Error(`No chromium package found for ${arch}`);
    versionsByArch[arch] = found;
  }
  const newest = newestInstallableChromium({ versionsByArch });
  if (!newest) {
    throw new Error(
      `No chromium build is available on every architecture: ${JSON.stringify(versionsByArch)}`,
    );
  }
  return newest;
}

const write = process.argv.includes("--write");
const newest = await newestOnArchive();
const stale: string[] = [];

for (const file of CHROMIUM_DOCKERFILES) {
  const filePath = path.join(ROOT, file);
  const dockerfile = readFileSync(filePath, "utf8");
  const pinned = readPinnedChromium({ dockerfile });
  if (pinned === undefined) throw new Error(`${file} has no ARG CHROMIUM_VERSION pin`);
  if (pinned === newest) continue;
  stale.push(`${file}: pinned ${pinned}, Debian offers ${newest}`);
  if (write) {
    writeFileSync(filePath, writePinnedChromium({ dockerfile, version: newest }));
  }
}

if (stale.length === 0) {
  console.log(`Chromium pin is current (${newest}).`);
} else {
  console.log(stale.join("\n"));
  if (write) {
    writeFileSync(
      path.join(ROOT, ".changeset", "chromium-pin-update.md"),
      chromiumChangeset({ version: newest }),
    );
    if (process.env.GITHUB_OUTPUT) {
      appendFileSync(process.env.GITHUB_OUTPUT, `version=${newest}\nstale=true\n`);
    }
    console.log(`Updated the pin to ${newest}.`);
  } else {
    console.error(
      `\nThe pinned Chromium is stale. Run \`bun run scripts/check-chromium-pin.ts --write\` to update it to ${newest}.`,
    );
    process.exit(1);
  }
}
