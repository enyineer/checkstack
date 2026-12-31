import Redis from "ioredis";

/** The Redis of the integration lane. */
export function itRedis(): { host: string; port: number; password?: string } {
  const url = new URL(
    process.env.CHECKSTACK_IT_REDIS_URL ?? "redis://localhost:6379",
  );
  return {
    host: url.hostname,
    port: Number(url.port || 6379),
    ...(url.password ? { password: url.password } : {}),
  };
}

export async function withRedis<R>(work: (redis: Redis) => Promise<R>): Promise<R> {
  const redis = new Redis({ ...itRedis(), maxRetriesPerRequest: 1 });
  try {
    return await work(redis);
  } finally {
    redis.disconnect();
  }
}

export async function redisKeys({ start }: { start: string }): Promise<string[]> {
  return await withRedis(async (redis) => {
    const keys: string[] = [];
    let cursor = "0";
    do {
      const [next, found] = await redis.scan(
        cursor,
        "MATCH",
        `${start}*`,
        "COUNT",
        1000,
      );
      keys.push(...found);
      cursor = next;
    } while (cursor !== "0");
    return keys;
  });
}

export async function deleteRedisKeys({ start }: { start: string }): Promise<void> {
  const keys = await redisKeys({ start });
  if (keys.length > 0) await withRedis((redis) => redis.unlink(...keys));
}
