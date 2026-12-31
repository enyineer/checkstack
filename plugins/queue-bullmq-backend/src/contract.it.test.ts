/**
 * The shared queue contract against a real Redis (`CHECKSTACK_IT=1`,
 * `CHECKSTACK_IT_REDIS_URL`). Each "pod" is a separate plugin object with its
 * own connections, like a separate process.
 */
import { describeQueueContract } from "@checkstack/test-utils-backend";
import { BullMQPlugin } from "./plugin";
import { deleteRedisKeys, itRedis } from "./redis-test-support";

describeQueueContract({
  name: "BullMQ",
  skip: !process.env.CHECKSTACK_IT,
  createPod: ({ storage, concurrency }) => ({
    plugin: new BullMQPlugin({
      namespace: "",
      timings: { backlogSettleMs: 200 },
    }),
    config: { ...itRedis(), db: 0, keyPrefix: `it-${storage}:`, concurrency },
  }),
  cleanup: ({ storage }) => deleteRedisKeys({ start: `it-${storage}:` }),
});
