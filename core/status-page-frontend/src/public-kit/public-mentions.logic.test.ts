import { describe, expect, test } from "bun:test";
import { buildMentionMarkdown } from "@checkstack/common";
import {
  collectRefsFromValue,
  publicRefKey,
  resolvePublicMentionHref,
} from "./public-mentions.logic";

const link = (type: string, id: string, label = "Label") =>
  buildMentionMarkdown({ type, id, label });

describe("collectRefsFromValue", () => {
  test("finds a reference in a nested widget DTO", () => {
    // The page renders a heterogeneous list of widget DTOs whose shapes it does
    // not know, so the scan is structural rather than per-widget.
    const blocks = [
      {
        id: "b1",
        type: "statuspage.incidents",
        data: {
          incidents: [
            { id: "i1", updates: [{ message: `Caused by ${link("maintenance", "m1")}` }] },
          ],
        },
      },
    ];

    expect(collectRefsFromValue({ value: blocks })).toEqual([
      { type: "maintenance", id: "m1" },
    ]);
  });

  test("de-duplicates a reference repeated across blocks", () => {
    const blocks = [
      { data: { updates: [{ message: link("incident", "i1") }] } },
      { data: { updates: [{ message: link("incident", "i1") }] } },
    ];

    expect(collectRefsFromValue({ value: blocks })).toEqual([
      { type: "incident", id: "i1" },
    ]);
  });

  test("returns nothing for content with no mentions", () => {
    expect(
      collectRefsFromValue({
        value: { data: { text: "All systems operational." } },
      }),
    ).toEqual([]);
  });

  test("handles undefined content (the page has not loaded yet)", () => {
    expect(collectRefsFromValue({ value: undefined })).toEqual([]);
  });

  test("ignores object KEYS, scanning only values", () => {
    // Keys are field names, never authored content.
    const value = { [link("incident", "from-key")]: "plain value" };

    expect(collectRefsFromValue({ value })).toEqual([]);
  });

  test("caps the number of refs collected", () => {
    const value = Array.from({ length: 50 }, (_, i) => link("incident", `i${i}`));

    expect(collectRefsFromValue({ value, limit: 10 })).toHaveLength(10);
  });

  test("survives a deeply nested structure", () => {
    const value = { a: { b: { c: [{ d: { e: link("incident", "deep") } }] } } };

    expect(collectRefsFromValue({ value })).toEqual([
      { type: "incident", id: "deep" },
    ]);
  });

  test("ignores non-string leaves", () => {
    const value = { n: 1, b: true, nil: null, un: undefined, d: new Date(0) };

    expect(collectRefsFromValue({ value })).toEqual([]);
  });
});

describe("resolvePublicMentionHref", () => {
  const buildDetailHref = ({
    kind,
    id,
  }: {
    kind: string;
    id: string;
  }) => `/view/page/${kind}/${id}`;

  test("links a reference THIS page surfaces", () => {
    expect(
      resolvePublicMentionHref({
        ref: { type: "maintenance", id: "m1" },
        resolvedKinds: new Map([["maintenance/m1", "maintenance"]]),
        buildDetailHref,
      }),
    ).toBe("/view/page/maintenance/m1");
  });

  test("withholds a reference the page does NOT surface", () => {
    // The confidentiality case: an internal-only incident referenced from a
    // public update must stay plain text. A dead link would still confirm it
    // exists.
    expect(
      resolvePublicMentionHref({
        ref: { type: "incident", id: "internal-only" },
        resolvedKinds: new Map([["maintenance/m1", "maintenance"]]),
        buildDetailHref,
      }),
    ).toBeUndefined();
  });

  test("withholds every reference while the check is in flight", () => {
    expect(
      resolvePublicMentionHref({
        ref: { type: "maintenance", id: "m1" },
        resolvedKinds: undefined,
        buildDetailHref,
      }),
    ).toBeUndefined();
  });

  test("withholds every reference when detail linking is disabled", () => {
    // The builder preview has no public URLs to point at.
    expect(
      resolvePublicMentionHref({
        ref: { type: "maintenance", id: "m1" },
        resolvedKinds: new Map([["maintenance/m1", "maintenance"]]),
        buildDetailHref: null,
      }),
    ).toBeUndefined();
  });

  test("withholds a surfaced reference whose detail kind has no public page", () => {
    // The backend echoes the declared kind; when this frontend has no page for
    // it the href builder yields nothing and the label stays plain text.
    expect(
      resolvePublicMentionHref({
        ref: { type: "slo", id: "s1" },
        resolvedKinds: new Map([["slo/s1", "slo"]]),
        buildDetailHref: () => undefined,
      }),
    ).toBeUndefined();
  });

  test("does not confuse the same id across two types", () => {
    const resolvedKinds = new Map([["incident/shared", "incident"]]);

    expect(
      resolvePublicMentionHref({
        ref: { type: "incident", id: "shared" },
        resolvedKinds,
        buildDetailHref,
      }),
    ).toBe("/view/page/incident/shared");
    expect(
      resolvePublicMentionHref({
        ref: { type: "maintenance", id: "shared" },
        resolvedKinds,
        buildDetailHref,
      }),
    ).toBeUndefined();
  });
});

describe("publicRefKey", () => {
  test("distinguishes the same id under different types", () => {
    expect(publicRefKey({ type: "incident", id: "x" })).not.toBe(
      publicRefKey({ type: "maintenance", id: "x" }),
    );
  });
});
