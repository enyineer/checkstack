import { describe, expect, it } from "bun:test";
import { buildInAppDetailHref } from "./public-detail-href";

describe("buildInAppDetailHref", () => {
  it("builds the in-app public path for any kind a widget declares", () => {
    const href = buildInAppDetailHref({ slug: "acme" });
    expect(href({ kind: "incident", id: "i1" })).toBe("/statuspage/view/acme/incident/i1");
    expect(href({ kind: "deploy", id: "d1" })).toBe("/statuspage/view/acme/deploy/d1");
  });
});
