import { describe, expect, it } from "bun:test";
import { readFileSync } from "node:fs";
import path from "node:path";
import { Glob } from "bun";

/**
 * Guard (M6 of the final architecture critique): ONE create path per object.
 *
 * The health check quick start dialog grew its own create flow next to the
 * create page (its own validation, its own defaults, its own create-and-assign
 * call), so the two drifted. A frontend creates an object from exactly one
 * place: its create page. Every other entry point (an empty state, a system
 * page, onboarding, a tip) links to that page.
 *
 * The table lists, per create procedure, the ONE frontend file allowed to call
 * it. A second caller fails here; fold it into the create page instead.
 */
const ROOT = path.resolve(import.meta.dir, "..");

const CREATE_PATHS: Record<string, string> = {
  "healthCheckClient.createConfiguration": "core/healthcheck-frontend/src/pages/HealthCheckEditorPage.tsx",
  "healthCheckClient.createAndAssign": "core/healthcheck-frontend/src/pages/HealthCheckEditorPage.tsx",
};

describe("one create path", () => {
  it("each create procedure has exactly one frontend caller", () => {
    const callers: Record<string, string[]> = {};
    for (const pattern of ["core/*-frontend/src/**/*.tsx", "core/*-frontend/src/**/*.ts", "plugins/*-frontend/src/**/*.{ts,tsx}"]) {
      for (const file of new Glob(pattern).scanSync({ cwd: ROOT })) {
        if (/\.(test|stories)\.tsx?$/.test(file)) continue;
        const source = readFileSync(path.join(ROOT, file), "utf8");
        for (const call of Object.keys(CREATE_PATHS)) {
          const escaped = call.replace(".", "\\.");
          if (new RegExp(`\\b${escaped}\\.use(?:Gated)?Mutation\\(`).test(source)) {
            (callers[call] ??= []).push(file);
          }
        }
      }
    }
    for (const [call, owner] of Object.entries(CREATE_PATHS)) {
      expect({ call, callers: [...new Set(callers[call] ?? [])].toSorted() }).toEqual({
        call,
        callers: [owner],
      });
    }
  });
});
