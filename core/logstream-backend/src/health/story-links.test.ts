import { describe, expect, it } from "bun:test";
import { resolveStoredText } from "@checkstack/common";
import type { SafeDatabase } from "@checkstack/backend-api";
import type * as schema from "../schema";
import type { Storage } from "../storage";
import { LogStreamHealthStrategy } from "./strategy";

describe("log stream health strategy story links", () => {
  const strategy = new LogStreamHealthStrategy({
    db: {} as unknown as SafeDatabase<typeof schema>,
    storage: {} as unknown as Storage,
  });

  it("leads the problem story with Open stream, naming the stream the check reads", () => {
    const [link] = strategy.storyLinks({ config: { streamId: "stream-1" } });
    expect(link).toMatchObject({
      namespace: "logstream",
      kindId: "stream",
      resourceId: "stream-1",
      role: "primary",
    });
    expect(resolveStoredText(link!.label)).toBe("Open stream");
  });

  it("contributes nothing for a stored config without a stream id", () => {
    expect(strategy.storyLinks({ config: {} })).toEqual([]);
  });
});
