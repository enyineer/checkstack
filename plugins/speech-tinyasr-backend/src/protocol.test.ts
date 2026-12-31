import { describe, expect, it } from "bun:test";
import {
  createFrameDecoder,
  createTranscriptState,
  encodeFrame,
  MAX_FRAME_BYTES,
  openPayload,
  textOfWords,
} from "./protocol";

const word = (text: string) => ({ text, start: 0, end: 1 });

describe("frames", () => {
  const frames = [
    { type: 1, session: 7, payload: new Uint8Array([1, 2, 3]) },
    { type: 3, session: 70_000, payload: new Uint8Array(0) },
    { type: 2, session: 1, payload: new Uint8Array(300).fill(9) },
  ];
  const bytes = new Uint8Array(
    frames.flatMap((frame) => [...encodeFrame(frame)]),
  );

  for (const size of [1, 5, 9, 100, 10_000]) {
    it(`reads them back from pieces of ${size} bytes`, () => {
      const decoder = createFrameDecoder();
      const out = [];
      for (let at = 0; at < bytes.length; at += size) {
        out.push(...decoder.push({ bytes: bytes.slice(at, at + size) }));
      }
      expect(out).toEqual(frames);
    });
  }

  it("refuses a frame that is too large", () => {
    const head = new Uint8Array(9);
    new DataView(head.buffer).setUint32(0, MAX_FRAME_BYTES + 1, true);
    expect(() => createFrameDecoder().push({ bytes: head })).toThrow(
      "invalid frame",
    );
  });

  it("writes mode, language and hints", () => {
    const payload = openPayload({
      live: false,
      language: "de",
      hints: "ja, nein",
    });
    expect(payload[0]).toBe(1);
    expect(new TextDecoder().decode(payload.slice(1))).toBe("de\nja, nein");
  });
});

describe("what a live recognition has heard", () => {
  it("keeps the committed words and shows the open ones as partial text", () => {
    const state = createTranscriptState();
    const first = state.apply({
      events: [
        { type: "commit", words: [word("Ja,")] },
        { type: "partial", open: [word("ich")], tail: [word("über...")] },
      ],
    });
    expect(first.partial).toBe("Ja, ich über...");
    state.apply({ events: [{ type: "commit", words: [word("ich")] }] });
    expect(textOfWords({ words: state.words() })).toBe("Ja, ich");
  });

  it("reports an end of turn only when the sentence is judged finished", () => {
    const state = createTranscriptState();
    const at = (p: number) =>
      state.apply({ events: [{ type: "eou", at: 1.5, p }] }).endOfTurnMs;
    expect(at(0.9)).toBe(1500);
    expect(at(0.3)).toBeUndefined();
  });

  it("writes joined words without a space", () => {
    expect(
      textOfWords({ words: [word("你"), { ...word("好"), join: true }] }),
    ).toBe("你好");
  });
});
