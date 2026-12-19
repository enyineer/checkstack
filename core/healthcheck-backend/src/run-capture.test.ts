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

  it("drops malformed entries and not-JSON values, never throws", () => {
    expect(captureImages({ field: "s", value: "not json" })).toEqual([]);
    expect(captureImages({ field: "s", value: JSON.stringify({ a: 1 }) })).toEqual([]);
    expect(
      captureImages({ field: "s", value: JSON.stringify([{ label: "x" }, image("ok")]) }),
    ).toHaveLength(1);
  });

  it("caps the count and the total encoded size", () => {
    const many = Array.from({ length: CAPTURE_IMAGES_MAX_COUNT + 10 }, (_, i) => image(`s${i}`));
    expect(captureImages({ field: "s", value: JSON.stringify(many) })).toHaveLength(
      CAPTURE_IMAGES_MAX_COUNT,
    );
    const big = "A".repeat(Math.ceil((CAPTURE_IMAGES_MAX_BYTES * 4) / 3) / 2);
    const sections = captureImages({
      field: "s",
      value: JSON.stringify([image("a", big), image("b", big), image("c", big)]),
    });
    expect(sections.length).toBeLessThan(3);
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
