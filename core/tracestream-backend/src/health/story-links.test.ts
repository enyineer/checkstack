import { describe, expect, it } from "bun:test";
import { resolveStoredText } from "@checkstack/common";
import type { Storage } from "../storage";
import { TraceStreamHealthStrategy } from "./strategy";

describe("trace stream health strategy story links", () => {
  const strategy = new TraceStreamHealthStrategy({ storage: {} as unknown as Storage });

  it("leads the problem story with Open stream, naming the stream the check reads", () => {
    const [link] = strategy.storyLinks({ config: { streamId: "stream-1" } });
    expect(link).toMatchObject({
      namespace: "tracestream",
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
