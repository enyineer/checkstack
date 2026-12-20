import { describe, expect, it } from "bun:test";
import { z } from "zod";
import { healthResultSchema, healthResultString } from "@checkstack/healthcheck-common";
import {
  CAPTURE_IMAGES_MAX_BYTES,
  CAPTURE_IMAGES_MAX_COUNT,
  buildCollectorCapture,
  captureImages,
} from "./run-capture";

describe("captureImages (x-capture-images fields)", () => {
  const image = (label: string, base64 = "QUJD") => ({
    label,
    mimeType: "image/jpeg",
    base64,
    width: 10,
    height: 10,
  });

  it("turns a JSON image list into image sections with their byte length", () => {
    const sections = captureImages({ field: "screenshots", value: JSON.stringify([image("1. Open")]) });
    expect(sections).toEqual([
      {
        kind: "image",
        field: "screenshots",
        label: "1. Open",
        mimeType: "image/jpeg",
        base64: "QUJD",
        width: 10,
        height: 10,
        byteLength: 3,
      },
    ]);
  });

  const kindsOf = (sections: ReturnType<typeof captureImages>) => sections.map((section) => section.kind);

  it("records an unreadable value as one omission instead of returning nothing", () => {
    for (const value of ["not json", JSON.stringify({ a: 1 })]) {
      expect(captureImages({ field: "s", value })).toEqual([
        expect.objectContaining({ kind: "imageOmitted", field: "s", reason: "unreadable" }),
      ]);
    }
  });

  it("keeps a malformed entry as an omission in its place, never throws", () => {
    const sections = captureImages({ field: "s", value: JSON.stringify([{ label: "x" }, image("ok")]) });
    expect(kindsOf(sections)).toEqual(["imageOmitted", "image"]);
    expect(sections[0]).toMatchObject({ label: "x", reason: "unreadable" });
  });

  it("passes the producer's omissions through with their reason and sentence", () => {
    const sections = captureImages({
      field: "s",
      value: JSON.stringify([
        image("1. Open"),
        { label: "2. Click", omitted: { reason: "too-large", message: "larger than the 180 KB limit" } },
        { label: "3. Wait", omitted: { reason: "capture-failed", message: "the page was navigating" } },
      ]),
    });
    expect(sections).toEqual([
      expect.objectContaining({ kind: "image", label: "1. Open" }),
      { kind: "imageOmitted", field: "s", label: "2. Click", reason: "too-large", message: "larger than the 180 KB limit" },
      { kind: "imageOmitted", field: "s", label: "3. Wait", reason: "capture-failed", message: "the page was navigating" },
    ]);
  });

  it("records every image past the count cap as an omission: one section per entry", () => {
    const many = Array.from({ length: CAPTURE_IMAGES_MAX_COUNT + 10 }, (_, i) => image(`s${i}`));
    const sections = captureImages({ field: "s", value: JSON.stringify(many) });
    expect(sections).toHaveLength(many.length);
    expect(sections.filter((section) => section.kind === "image")).toHaveLength(CAPTURE_IMAGES_MAX_COUNT);
    const overflow = sections.filter((section) => section.kind === "imageOmitted");
    expect(overflow).toHaveLength(10);
    expect(overflow.every((section) => section.kind === "imageOmitted" && section.reason === "over-storage-limit")).toBe(true);
  });

  it("records every image past the byte cap as an omission: one section per entry", () => {
    const big = "A".repeat(Math.ceil((CAPTURE_IMAGES_MAX_BYTES * 4) / 3) / 2);
    const sections = captureImages({
      field: "s",
      value: JSON.stringify([image("a", big), image("b", big), image("c", big)]),
    });
    expect(sections).toHaveLength(3);
    expect(sections.filter((section) => section.kind === "image").length).toBeLessThan(3);
    expect(sections.at(-1)).toMatchObject({ kind: "imageOmitted", label: "c", reason: "over-storage-limit" });
  });
});

describe("buildCollectorCapture with an x-capture-images field", () => {
  const schema = healthResultSchema({
    screenshots: healthResultString({
      "x-chart-type": "text",
      "x-ephemeral": true,
      "x-anomaly-enabled": false,
      "x-capture-images": true,
    }).optional(),
  });

  it("captures the images instead of a truncated body", () => {
    const capture = buildCollectorCapture({
      result: {
        screenshots: JSON.stringify([
          { label: "1. Open", mimeType: "image/png", base64: "QUJD", width: 4, height: 4 },
        ]),
      },
      schema: schema as z.ZodType,
    });
    expect(capture?.sections).toEqual([expect.objectContaining({ kind: "image", label: "1. Open" })]);
  });
});
