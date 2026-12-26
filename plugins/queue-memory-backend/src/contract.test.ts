import { describeQueueContract } from "@checkstack/test-utils-backend";
import { InMemoryQueuePlugin } from "./plugin";

describeQueueContract({
  name: "In-memory",
  delayScale: 0.1,
  createPod: ({ concurrency }) => ({
    plugin: new InMemoryQueuePlugin(),
    config: {
      concurrency,
      maxQueueSize: 1000,
      delayMultiplier: 0.1,
      heartbeatIntervalMs: 0,
    },
  }),
});
