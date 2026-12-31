/**
 * What older releases left in Redis, for the upgrade tests: see
 * `test-fixtures/queue-bullmq`. Not part of the plugin.
 */
import path from "node:path";
import { z } from "zod";
import { withRedis } from "./redis-test-support";

const fixtureSchema = z.object({
  capturedAt: z.number(),
  entries: z.array(
    z.discriminatedUnion("type", [
      z.object({ key: z.string(), type: z.literal("string"), value: z.string() }),
      z.object({
        key: z.string(),
        type: z.literal("hash"),
        value: z.record(z.string(), z.string()),
      }),
      z.object({
        key: z.string(),
        type: z.enum(["list", "set", "zset"]),
        value: z.array(z.string()),
      }),
    ]),
  ),
});

/** BullMQ stores a delayed job's due time in the upper bits of its score. */
const SCORE_UNIT = 0x10_00;

/** The times BullMQ keeps on a job. */
const JOB_TIMES = ["timestamp", "processedOn", "finishedOn"];

/** Write the fixture as if the old platform had stopped `ageMs` ago. */
export async function restoreFixture({
  version,
  keyPrefix,
  ageMs = 0,
}: {
  version: string;
  keyPrefix: string;
  ageMs?: number;
}): Promise<void> {
  const file = path.join(
    import.meta.dir,
    `../../../test-fixtures/queue-bullmq/redis-${version}.json`,
  );
  const { capturedAt, entries } = fixtureSchema.parse(await Bun.file(file).json());
  // Every job gets as old as if the platform had stopped `ageMs` ago. A delayed
  // job's due time is stored twice: as its score, and as its timestamp plus its
  // delay.
  const shift = Date.now() - capturedAt - ageMs;
  await withRedis(async (redis) => {
    for (const { key: relative, type, value } of entries) {
      const key = `${keyPrefix}${relative}`;
      switch (type) {
      case "string": {
      await redis.set(key, value);
      break;
      }
      case "hash": {
        await redis.hset(
          key,
          value.timestamp !== undefined && !/:repeat:[^:]/.test(relative)
            ? {
                ...value,
                ...Object.fromEntries(
                  JOB_TIMES.filter((field) => value[field] !== undefined).map((field) => [
                    field,
                    String(Number(value[field]) + shift),
                  ]),
                ),
              }
            : value,
        );
      
      break;
      }
      case "list": {
      await redis.rpush(key, ...value);
      break;
      }
      case "set": {
      await redis.sadd(key, ...value);
      break;
      }
      default: {
        for (let index = 0; index < value.length; index += 2) {
          const member = value[index]!;
          let score = Number(value[index + 1]);
          // The ids of recurring runs contain their time, so those stay: the
          // platform was off when they were due.
          if (relative.endsWith(":delayed") && !member.startsWith("repeat:")) {
            score += shift * SCORE_UNIT;
          }
          // Finished jobs are sorted by the time they finished.
          if (/:(completed|failed)$/.test(relative)) score += shift;
          await redis.zadd(key, score, member);
        }
      }
      }
    }
  });
}
