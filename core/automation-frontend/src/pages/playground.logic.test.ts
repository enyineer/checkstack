import { describe, expect, it } from "bun:test";
import { playgroundEnvelope } from "./playground.logic";

describe("playgroundEnvelope", () => {
  it("renders a template as a text body", () => {
    const envelope = playgroundEnvelope({ kind: "ok", mode: "template", output: "Hi" });
    expect(envelope.verdict).toBe("passed");
    expect(envelope.summary).toBe("Rendered 2 characters");
    expect(envelope.sections[0]).toMatchObject({ kind: "body", text: "Hi", byteLength: 2 });
  });

  it("states a condition's value", () => {
    expect(playgroundEnvelope({ kind: "ok", mode: "condition", booleanResult: false }).summary).toBe(
      "The condition is false",
    );
  });

  it("fails with where the error is", () => {
    expect(playgroundEnvelope({ kind: "err", message: "unexpected }", line: 2, column: 5 })).toEqual({
      verdict: "failed",
      summary: "Render failed: unexpected } (line 2, column 5)",
      sections: [],
    });
  });
});
