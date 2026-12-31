import { afterAll, beforeAll, describe, expect, it } from "bun:test";
import { readFileSync, readdirSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import {
  isIntegrationEnabled,
  withTestDb,
  type TestDb,
} from "@checkstack/test-utils-backend";
import type { ActiveProblem } from "@checkstack/problems-common";
import { OnCallResolver } from "./on-call";
import { PageStore } from "./page-store";
import { matchPagesWithProblems } from "./problem-paging";
import * as schema from "./schema";
import { OncallService } from "./service";

const migrationsFolder = resolve(
  dirname(fileURLToPath(import.meta.url)),
  "..",
  "drizzle",
);

describe.skipIf(!isIntegrationEnabled())(
  "which problems a policy alerts for (real Postgres)",
  () => {
    let testDb: TestDb<typeof schema>;
    let service: OncallService;
    const levels = [
      {
        timeoutMinutes: 5,
        targets: [{ kind: "user" as const, id: "alice" }],
        callFlowId: null,
      },
    ];

    beforeAll(async () => {
      testDb = await withTestDb({ schema, migrationsFolder });
      service = new OncallService(testDb.db);
    });
    afterAll(async () => {
      await testDb?.dispose();
    });

    it("gives a policy of an earlier release every problem", async () => {
      // The row as it was before the columns existed, then the migration.
      await testDb.pool.query(
        "ALTER TABLE escalation_policies DROP COLUMN min_severity, DROP COLUMN problem_kind_ids",
      );
      await testDb.pool.query(
        "INSERT INTO escalation_policies (id, name) VALUES ('old', 'Old')",
      );
      const file = readdirSync(migrationsFolder).find((name) =>
        name.startsWith("0009_"),
      );
      const sql = readFileSync(resolve(migrationsFolder, file ?? ""), "utf8");
      for (const statement of sql.split("--> statement-breakpoint")) {
        await testDb.pool.query(statement);
      }
      expect(await service.getPolicy({ id: "old" })).toMatchObject({
        minSeverity: "info",
        problemKindIds: null,
      });
    });

    it("stores the filter and keeps it when an update leaves it out", async () => {
      const { id } = await service.createPolicy({
        input: {
          name: "Nights",
          levels,
          minSeverity: "error",
          problemKindIds: ["slo.breach"],
        },
      });
      await service.updatePolicy({ input: { id, name: "Nights and weekends" } });
      expect(await service.getPolicy({ id })).toMatchObject({
        minSeverity: "error",
        problemKindIds: ["slo.breach"],
      });
      await service.updatePolicy({
        input: { id, minSeverity: "warning", problemKindIds: null },
      });
      expect((await service.policyAlertFilters({ ids: [id] })).get(id)).toEqual({
        minSeverity: "warning",
        problemKindIds: null,
      });
    });

    it("reconciles with the policy's filter, and picks up what a changed policy covers", async () => {
      const now = new Date("2026-03-01T10:00:00Z");
      const minutesAgo = (minutes: number) =>
        new Date(now.getTime() - minutes * 60_000);
      const { id: policyId } = await service.createPolicy({
        input: { name: "Critical", levels, minSeverity: "error" },
      });
      await testDb.db
        .insert(schema.schedules)
        .values({ id: "sch", name: "Rota", timeZone: "UTC" });
      await testDb.db.insert(schema.attachments).values({
        id: "att",
        targetKind: "system",
        targetId: "sys-1",
        scheduleId: "sch",
        policyId,
      });
      const resolver = new OnCallResolver({
        service,
        providers: {} as never,
        directory: {
          groupMembership: async () => new Map(),
          ownerTeamIds: async () => new Map(),
        } as never,
        readExternal: async () => {
          throw new Error("not read");
        },
      });
      const warning: ActiveProblem = {
        id: "p-warning",
        kindId: "healthcheck.check-failing",
        systemId: "sys-1",
        title: "Slow",
        severity: "warning",
        muted: false,
        episode: 1,
        noticedAt: minutesAgo(5),
        lastBadAt: minutesAgo(1),
        recovering: false,
        escalatedAt: null,
        takenAt: null,
      };
      const opened: string[] = [];
      const run = () =>
        matchPagesWithProblems({
          store: new PageStore(testDb.db),
          paging: { resolve: async () => "done" },
          listActiveProblems: async () => [warning],
          pageSize: 500,
          policyFiltersFor: (args) => resolver.policyFiltersFor(args),
          openFor: async ({ problem }) => {
            opened.push(problem.id);
          },
          now: () => now,
        });
      await run();
      expect(opened).toEqual([]);
      await service.updatePolicy({
        input: { id: policyId, minSeverity: "info" },
      });
      await run();
      expect(opened).toEqual(["p-warning"]);
    });
  },
);
