import { describe, expect, it } from "bun:test";
import { parseEventPayloadText } from "./event-check.logic";

describe("parseEventPayloadText", () => {
  it("accepts a JSON object only", () => {
    expect(parseEventPayloadText({ text: '{"a":1}' })).toEqual({ ok: true, payload: { a: 1 } });
    expect(parseEventPayloadText({ text: "[1]" }).ok).toBe(false);
    expect(parseEventPayloadText({ text: "nope" }).ok).toBe(false);
  });
});
