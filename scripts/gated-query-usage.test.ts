import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { Glob } from "bun";
// Root scripts import workspace code via relative SOURCE paths.
import { ACCESS_FACT_PROCEDURES } from "../core/auth-common/src/rpc-contract.ts";
import { findUngatedReads, type UngatedRead } from "./gated-query-usage.logic";

/**
 * Guard: every frontend read is gate-fused. A plugin client has no plain
 * `useQuery` (a compile error, proven in `core/frontend-api/src/gated-read.test.ts`);
 * this fails on the ways around it: TanStack's own read hooks imported into a
 * frontend, and the access-machinery-only `useAccessFactQuery` on anything but
 * the caller's own access facts. Strict: no baseline, no allowlist. See
 * `gated-query-usage.logic.ts`.
 */

const ROOT = join(import.meta.dir, "..");
const FRONTENDS = [
  "core/*-frontend/src/**/*.{ts,tsx}",
  "plugins/*-frontend/src/**/*.{ts,tsx}",
  "core/ui/src/**/*.{ts,tsx}",
];

describe("every frontend read is gated", () => {
  test("no ungated read in frontend sources", async () => {
    const offenders: UngatedRead[] = [];
    let scanned = 0;
    for (const pattern of FRONTENDS) {
      for await (const file of new Glob(pattern).scan(ROOT)) {
        if (/\.(?:test|stories)\.tsx?$/.test(file)) continue;
        scanned++;
        const source = readFileSync(join(ROOT, file), "utf8");
        offenders.push(
          ...findUngatedReads({ file, source, accessFacts: ACCESS_FACT_PROCEDURES }),
        );
      }
    }
    expect(scanned).toBeGreaterThan(100);
    expect(offenders.map((o) => `${o.file}:${o.line} ${o.reason}`)).toEqual([]);
  });
});

describe("findUngatedReads", () => {
  const facts = ["getMyAccessRules"];
  const check = (source: string) =>
    findUngatedReads({ file: "x.tsx", source, accessFacts: facts }).map((o) => o.line);

  test("flags TanStack's read hooks imported into a frontend", () => {
    expect(check(`import { useQuery, useQueryClient } from "@tanstack/react-query";`)).toEqual([1]);
    expect(check(`import { keepPreviousData, useQueries as many } from "@tanstack/react-query";`)).toEqual([1]);
  });

  test("accepts the query client, types and non-read helpers", () => {
    expect(check(`import { useQueryClient, keepPreviousData } from "@tanstack/react-query";`)).toEqual([]);
    expect(check(`import type { UseQueryResult } from "@tanstack/react-query";`)).toEqual([]);
    expect(check(`import { usePluginClient, type GatedRead } from "@checkstack/frontend-api";`)).toEqual([]);
  });

  test("allows useAccessFactQuery only on an AuthApi access fact", () => {
    expect(
      check(`const auth = usePluginClient(AuthApi);
auth.getMyAccessRules.useAccessFactQuery({}, { enabled: true });`),
    ).toEqual([]);
    expect(
      check(`const auth = usePluginClient(AuthApi);
auth.getUsers.useAccessFactQuery({}, { enabled: true });`),
    ).toEqual([2]);
    expect(
      check(`const other = usePluginClient(OtherApi);
other.getMyAccessRules.useAccessFactQuery({}, { enabled: true });`),
    ).toEqual([2]);
  });
});
