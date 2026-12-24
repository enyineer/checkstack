import { describe, expect, it } from "bun:test";
import type { StatusPageBlock } from "@checkstack/status-page-common";
import {
  BUILDER_FIELD_IDS,
  blockAnchor,
  builderIssues,
  builderSections,
  publicationState,
  saveSummary,
} from "./status-page-builder.logic";

const block = (id: string, config: Record<string, unknown> = {}): StatusPageBlock => ({
  id,
  type: "text",
  config,
});

describe("builderSections", () => {
  it("starts with the blocks and ends with who can edit", () => {
    const ids = (canPublish: boolean) => builderSections({ canPublish }).map(({ id }) => id);
    expect(ids(true)).toEqual(["blocks", "page", "domain", "email", "access"]);
    expect(ids(false)).toEqual(["blocks", "page", "access"]);
  });
});

describe("builderIssues", () => {
  const good = {
    title: "Acme",
    slug: "acme",
    logoUrl: "",
    blockNames: new Map([["b1", "Core systems"]]),
    invalidBlockIds: [],
    serverMessages: [],
  };

  it("has none for a complete page", () => {
    expect(builderIssues(good)).toEqual([]);
    expect(builderIssues({ ...good, logoUrl: "https://a.example/logo.svg" })).toEqual([]);
  });

  it("leads to the field or the block that has to change", () => {
    const issues = builderIssues({
      ...good,
      title: " ",
      slug: "Not OK",
      logoUrl: "logo.svg",
      invalidBlockIds: ["b1"],
    });
    expect(issues.map(({ anchor }) => anchor)).toEqual([
      blockAnchor({ blockId: "b1" }),
      BUILDER_FIELD_IDS.title,
      BUILDER_FIELD_IDS.slug,
      BUILDER_FIELD_IDS.logoUrl,
    ]);
    expect(issues[0]?.message).toBe("Fix the settings of Core systems.");
  });
});

describe("publicationState", () => {
  const blocks = [block("a"), block("b", { body: "x" })];

  it("has nothing to publish while visitors see the same blocks", () => {
    expect(publicationState({ published: true, blocks, publishedBlocks: structuredClone(blocks) })).toBe("published");
  });

  it("notices an edit, a new order and a removed block", () => {
    for (const edited of [
      [block("a"), block("b", { body: "y" })],
      blocks.toReversed(),
      blocks.slice(0, 1),
    ]) {
      expect(publicationState({ published: true, blocks: edited, publishedBlocks: blocks })).toBe("changed");
    }
  });

  it("is a draft whatever was published before", () => {
    expect(publicationState({ published: false, blocks, publishedBlocks: blocks })).toBe("draft");
  });
});

describe("saveSummary", () => {
  it("says who sees a saved change", () => {
    const text = (state: "draft" | "published" | "changed") =>
      saveSummary({ dirty: true, state, canPublish: true });
    expect(text("draft")).toContain("Nobody sees the page");
    expect(text("changed")).toContain("when you publish");
    expect(text("published")).toContain("at once");
  });

  it("tells somebody who cannot publish who can", () => {
    expect(saveSummary({ dirty: false, state: "draft", canPublish: false })).toContain("Publish status pages");
  });
});
