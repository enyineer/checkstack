import { describe, expect, it } from "bun:test";
import type { ResultSection } from "@checkstack/common";
import {
  entryHolds,
  entryId,
  groupImageSections,
  imageCaption,
  isImageSection,
  pictureCount,
  stepIndex,
  stepPicture,
  stripTabLabel,
} from "./image-strip.logic";

const image = (id: string, label: string, contentType = "image/jpeg"): ResultSection => ({
  kind: "body",
  id,
  label,
  text: "AAAA",
  byteLength: 3,
  contentType,
  binary: true,
});
const value: ResultSection = { kind: "value", id: "v", label: "Result", value: {} };

describe("groupImageSections", () => {
  it("groups consecutive pictures into one strip, keeping the other sections in order", () => {
    const entries = groupImageSections({
      sections: [value, image("a", "Browser · Screenshots · 1. Open"), image("b", "Browser · Screenshots · 2. Click"), value],
    });
    expect(entries.map((entry) => entry.kind)).toEqual(["section", "strip", "section"]);
    const strip = entries[1];
    if (strip?.kind !== "strip") throw new Error("expected a strip");
    expect(strip.images.map((picture) => picture.label)).toEqual(["1. Open", "2. Click"]);
    expect(strip.images[0]?.src).toBe("data:image/jpeg;base64,AAAA");
    expect(stripTabLabel({ images: strip.images })).toBe("Screenshots · 2");
  });

  it("does not turn non-images or SVG into pictures", () => {
    expect(isImageSection(image("a", "x", "image/svg+xml"))).toBe(false);
    expect(isImageSection({ kind: "body", id: "a", label: "x", text: "AAAA", byteLength: 3, contentType: "image/jpeg", binary: false })).toBe(false);
    expect(isImageSection({ kind: "body", id: "a", label: "x", text: "{}", byteLength: 2, contentType: "application/json" })).toBe(false);
    expect(groupImageSections({ sections: [value] }).every((entry) => entry.kind === "section")).toBe(true);
  });

  it("finds the entry that shows a section id, and names strips by their first picture", () => {
    const entries = groupImageSections({ sections: [image("a", "1"), image("b", "2")] });
    expect(entryId({ entry: entries[0]! })).toBe("a");
    expect(entryHolds({ entry: entries[0]!, sectionId: "b" })).toBe(true);
    expect(entryHolds({ entry: entries[0]!, sectionId: "z" })).toBe(false);
  });
});

describe("helpers", () => {
  it("takes the caption after the last separator", () => {
    expect(imageCaption({ label: "Screenshots · 3. Click" })).toBe("3. Click");
    expect(imageCaption({ label: "plain" })).toBe("plain");
  });

  it("wraps previous and next", () => {
    expect(stepIndex({ index: 0, count: 3, direction: -1 })).toBe(2);
    expect(stepIndex({ index: 2, count: 3, direction: 1 })).toBe(0);
    expect(stepIndex({ index: 0, count: 0, direction: 1 })).toBe(0);
  });
});

describe("omitted pictures", () => {
  const omitted = (id: string, label: string): ResultSection => ({
    kind: "body",
    id,
    label,
    text: "",
    byteLength: 0,
    contentType: "image/jpeg",
    binary: true,
    omitted: "No screenshot: larger than the 180 KB limit",
  });

  it("keeps a placeholder tile in the strip, in order, with its reason", () => {
    const [entry] = groupImageSections({
      sections: [image("a", "S · 1. Open"), omitted("b", "S · 2. Click"), image("c", "S · 3. Wait")],
    });
    if (entry?.kind !== "strip") throw new Error("expected a strip");
    expect(entry.images.map((picture) => picture.label)).toEqual(["1. Open", "2. Click", "3. Wait"]);
    expect(entry.images[1]?.omitted).toBe("No screenshot: larger than the 180 KB limit");
    expect(entry.images[0]?.omitted).toBeUndefined();
    expect(stripTabLabel({ images: entry.images })).toBe("Screenshots · 3");
    expect(pictureCount({ images: entry.images })).toBe(2);
  });

  it("steps over placeholders in the lightbox and stays put with no other picture", () => {
    const [entry] = groupImageSections({
      sections: [image("a", "1. A"), omitted("b", "2. B"), image("c", "3. C")],
    });
    if (entry?.kind !== "strip") throw new Error("expected a strip");
    expect(stepPicture({ images: entry.images, index: 0, direction: 1 })).toBe(2);
    expect(stepPicture({ images: entry.images, index: 2, direction: -1 })).toBe(0);
    const [only] = groupImageSections({ sections: [image("a", "1. A"), omitted("b", "2. B")] });
    if (only?.kind !== "strip") throw new Error("expected a strip");
    expect(stepPicture({ images: only.images, index: 0, direction: 1 })).toBe(0);
  });
});
