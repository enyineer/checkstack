import type Redis from "ioredis";
import { z } from "zod";

/** One registered consumer group of a queue, as stored in Redis. */
export interface ConsumerGroup {
  group: string;
  lifetime: "shared" | "instance";
  maxRetries: number;
  /** The lease ran out: no pod renewed the registration in time. */
  expired: boolean;
}

const storedGroupSchema = z.object({
  lifetime: z.enum(["shared", "instance"]),
  maxRetries: z.number().int().min(0),
  expiresAt: z.number(),
});

// Every script reads the clock of the Redis server: pods whose clocks differ
// must agree on whether a lease ran out.

/** Write a registration. Returns 1 when it was missing or expired before. */
const REGISTER_LUA = `
local now = redis.call('TIME')
local nowMs = now[1] * 1000 + math.floor(now[2] / 1000)
local before = redis.call('HGET', KEYS[1], ARGV[1])
local entry = cjson.encode({
  lifetime = ARGV[2],
  maxRetries = tonumber(ARGV[3]),
  expiresAt = nowMs + tonumber(ARGV[4]),
})
redis.call('HSET', KEYS[1], ARGV[1], entry)
if not before then return 1 end
if cjson.decode(before).expiresAt < nowMs then return 1 end
return 0
`;

/** All registrations, with the server's clock first. */
const LIST_LUA = `
local now = redis.call('TIME')
local result = redis.call('HGETALL', KEYS[1])
table.insert(result, 1, tostring(now[1] * 1000 + math.floor(now[2] / 1000)))
return result
`;

/** Remove a registration unless a pod renewed it since it was seen expired. */
const REMOVE_EXPIRED_LUA = `
local now = redis.call('TIME')
local nowMs = now[1] * 1000 + math.floor(now[2] / 1000)
local entry = redis.call('HGET', KEYS[1], ARGV[1])
if not entry then return 0 end
if cjson.decode(entry).expiresAt >= nowMs then return 0 end
return redis.call('HDEL', KEYS[1], ARGV[1])
`;

const listReplySchema = z.array(z.string()).min(1);

/**
 * The consumer groups of one queue, in a Redis hash every pod reads: the router
 * needs to know the groups of ALL pods, not only its own.
 *
 * A registration carries a lease that its pods keep renewing. A dead pod stops
 * renewing, so its groups expire without anybody noticing the death.
 */
export class GroupRegistry {
  constructor(
    private readonly options: { redis: Redis; key: string },
  ) {}

  /** Create or renew. Resolves to true when the group was not live before. */
  async register({
    group,
    lifetime,
    maxRetries,
    leaseMs,
  }: {
    group: string;
    lifetime: ConsumerGroup["lifetime"];
    maxRetries: number;
    leaseMs: number;
  }): Promise<boolean> {
    const isNew = await this.options.redis.eval(
      REGISTER_LUA,
      1,
      this.options.key,
      group,
      lifetime,
      String(maxRetries),
      String(leaseMs),
    );
    return isNew === 1;
  }

  async list(): Promise<ConsumerGroup[]> {
    const reply = listReplySchema.parse(
      await this.options.redis.eval(LIST_LUA, 1, this.options.key),
    );
    const now = Number(reply[0]);
    const groups: ConsumerGroup[] = [];
    for (let index = 1; index + 1 < reply.length; index += 2) {
      const entry = storedGroupSchema.parse(JSON.parse(reply[index + 1]!));
      groups.push({
        group: reply[index]!,
        lifetime: entry.lifetime,
        maxRetries: entry.maxRetries,
        expired: entry.expiresAt < now,
      });
    }
    return groups;
  }

  async remove({ group }: { group: string }): Promise<void> {
    await this.options.redis.hdel(this.options.key, group);
  }

  async removeExpired({ group }: { group: string }): Promise<void> {
    await this.options.redis.eval(
      REMOVE_EXPIRED_LUA,
      1,
      this.options.key,
      group,
    );
  }
}
