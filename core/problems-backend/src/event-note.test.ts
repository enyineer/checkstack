import { describe, expect, it } from "bun:test";
import { eventNoteFor } from "./service";

const read = (note: string) =>
  eventNoteFor({
    event: { type: "muted", note, ref: null },
    readableLabels: new Set(),
    canReadLink: () => false,
    canReadMute: () => false,
  });

describe("mute entries of an older release, which carry the name in the text", () => {
  it("never show any part of the name", () => {
    const by = 'silenced by the maintenance window "Deal; signed by Acme; soon"';
    expect(read(`Reopened while ${by}`)).toBe("Reopened while silenced");
    expect(read(`Still ${by}`)).toBe("Still silenced");
    expect(
      read(`Opened while ${by}; nothing is sent for this problem until that ends`),
    ).toBe(
      "Opened while silenced; nothing is sent for this problem until that ends",
    );
    expect(read("Reopened while silenced by a\nb; c")).toBe("Reopened while silenced");
  });

  it("stay as they are without a name", () => {
    expect(read("Reopened while silenced")).toBe("Reopened while silenced");
  });
});
