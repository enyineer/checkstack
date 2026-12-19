import { describe, expect, it, mock } from "bun:test";
import type { SafeDatabase } from "@checkstack/backend-api";
import { AnomalyService } from "./service";
import * as schema from "./schema";
import { decodeAnomalyCursor } from "./rules.logic";

/**
 * `listAnomaliesPage` without a live database: the drizzle chain is mocked and
 * the test asserts the page slicing, the DTO projection and the cursor.
 */

const row = (index: number) => ({
  id: `00000000-0000-4000-8000-00000000000${index}`,
  systemId: "sys-1",
  configurationId: "cfg-1",
  environmentId: null,
  fieldPath: "collectors.http.request.responseTimeMs",
  kind: "spike" as const,
  state: "anomaly" as const,
  direction: "above" as const,
  baselineValue: 100,
  baselineStdDev: 10,
  observedValue: "200",
  deviation: 10,
  suspiciousRunCount: 3,
  confirmationThreshold: 3,
  startedAt: new Date(`2026-06-07T10:0${index}:00.000Z`),
  confirmedAt: null,
  recoveredAt: null,
  suppressedAt: null,
  suppressedValue: null,
  suppressedBaseline: null,
  metadata: null,
});

function mockDb({
  rows,
  onLimit,
}: {
  rows: unknown[];
  onLimit?: (limit: number) => void;
}): SafeDatabase<typeof schema> {
  const db = {
    select: mock(() => ({
      from: mock(() => ({
        where: mock(() => ({
          orderBy: mock(() => ({
            limit: mock((limit: number) => {
              onLimit?.(limit);
              return Promise.resolve(rows);
            }),
          })),
        })),
      })),
    })),
  };
  return db as unknown as SafeDatabase<typeof schema>;
}

describe("AnomalyService.listAnomaliesPage", () => {
  it("returns a cursor when there is a further page", async () => {
    let requested = 0;
    const service = new AnomalyService(
      mockDb({
        rows: [3, 2, 1].map((index) => ({
          row: row(index),
          startedAtText: `2026-06-07 10:0${index}:00.123456`,
        })),
        onLimit: (limit) => {
          requested = limit;
        },
      }),
    );

    const page = await service.listAnomaliesPage({ limit: 2 });

    // One extra row is fetched to learn whether a next page exists.
    expect(requested).toBe(3);
    expect(page.items.map((item) => item.id)).toEqual([row(3).id, row(2).id]);
    expect(page.items[0].startedAt).toBe("2026-06-07T10:03:00.000Z");
    expect(decodeAnomalyCursor(page.nextCursor ?? "")).toEqual({
      startedAt: "2026-06-07 10:02:00.123456",
      id: row(2).id,
    });
  });

  it("returns no cursor on the last page", async () => {
    const service = new AnomalyService(
      mockDb({
        rows: [{ row: row(1), startedAtText: "2026-06-07 10:01:00" }],
      }),
    );
    const page = await service.listAnomaliesPage({ limit: 2 });
    expect(page.items).toHaveLength(1);
    expect(page.nextCursor).toBeNull();
  });

  it("short-circuits an empty system filter without querying", async () => {
    const db = mockDb({ rows: [] });
    const service = new AnomalyService(db);
    const page = await service.listAnomaliesPage({ systemIds: [] });
    expect(page).toEqual({ items: [], nextCursor: null });
    expect(db.select).not.toHaveBeenCalled();
  });
});
