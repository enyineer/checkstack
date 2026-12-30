/**
 * The upgrade path of the permission the AI step asks for, against a REAL
 * Postgres: the migration reads the stored definitions, the startup step grants
 * once.
 *
 * Gated on CHECKSTACK_IT, like the other `*.it.test.ts` files here.
 */
import { afterAll, beforeAll, describe, expect, it } from "bun:test";
import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { isIntegrationEnabled, withTestDb, type TestDb } from "@checkstack/test-utils-backend";
import * as schema from "../schema";
import { AI_STEP_ROLE, grantPendingRules } from "./pending-rule-grants";

const migrationsFolder = resolve(dirname(fileURLToPath(import.meta.url)), "../..", "drizzle");

let testDb: TestDb<typeof schema>;

const step = { action: "automation.ai_analyze", config: {} };
const definition = (actions: unknown[]) => JSON.stringify({ actions });

describe.skipIf(!isIntegrationEnabled())("permissions of steps already in use", () => {
  beforeAll(async () => {
    testDb = await withTestDb({ schema, migrationsFolder });
  });
  afterAll(async () => {
    await testDb?.dispose();
  });

  it("notes the accounts of automations with an AI step, and grants them once", async () => {
    const rows = [
      ["top", definition([step]), "app-top"],
      ["nested", definition([{ choose: [{ when: "true", sequence: [step] }] }]), "app-nested"],
      ["again", definition([{ parallel: [step] }]), "app-top"],
      ["other", definition([{ action: "automation.log" }]), "app-other"],
      ["nobody", definition([step]), null],
    ];
    for (const [id, json, runAs] of rows) {
      await testDb.pool.query(
        `INSERT INTO automations (id, name, definition, run_as_application_id) VALUES ($1, $1, $2, $3)`,
        [id, json, runAs],
      );
    }
    // The data statement of the migration, run on rows that existed before it.
    const file = readFileSync(resolve(migrationsFolder, "0028_puzzling_storm.sql"), "utf8");
    await testDb.pool.query(file.split("--> statement-breakpoint").at(-1)!);

    const calls: Array<{ applicationIds: string[]; accessRuleIds: string[] }> = [];
    const run = () =>
      grantPendingRules({
        db: testDb.db,
        logger: { info: () => {} },
        authClient: {
          grantApplicationRules: async (input) => {
            expect(input.role).toEqual(AI_STEP_ROLE);
            calls.push(input);
            return { applicationIds: input.applicationIds };
          },
        },
      });
    await run();
    await run();

    expect(calls).toHaveLength(1);
    expect(calls[0]?.applicationIds.toSorted()).toEqual(["app-nested", "app-top"]);
    expect(calls[0]?.accessRuleIds).toEqual(["ai.chat.read"]);
  });
});
