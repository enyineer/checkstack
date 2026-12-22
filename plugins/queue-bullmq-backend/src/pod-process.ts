/**
 * One pod as a real process, for the tests that kill it (`SIGKILL`, so nothing
 * of it can clean up). Not part of the plugin.
 */
import type { Logger } from "@checkstack/common";
import { BullMQPlugin } from "./plugin";

const logger: Logger = {
  debug: () => {},
  info: () => {},
  warn: (message) => console.error(message),
  error: (message) => console.error(message),
  child: () => logger,
};

const { config, timings } = JSON.parse(process.env.POD_CONFIG ?? "{}");
const queue = new BullMQPlugin({ namespace: "", timings }).createQueue<string>({
  name: "work",
  config,
  logger,
});
await queue.consume({
  consumer: async () => {},
  options: { consumerGroup: "dead-pod", groupLifetime: "instance" },
});
await queue.consume({
  consumer: async () => {
    process.stdout.write("running\n");
    await new Promise(() => {});
  },
  options: { consumerGroup: "work" },
});
