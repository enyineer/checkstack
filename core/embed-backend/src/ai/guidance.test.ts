import { describe, expect, it } from "bun:test";

import { buildEmbedGuidance, EMBED_WIDGET_TOOLS } from "./guidance";

describe("buildEmbedGuidance", () => {
  it("contributes one section naming the widget tools", () => {
    const sections = buildEmbedGuidance();
    expect(sections).toHaveLength(1);
    expect(sections[0]!.tools).toEqual([...EMBED_WIDGET_TOOLS]);
    expect(sections[0]!.body).toContain("{{tool:embed.listWidgetTypes}}");
  });
});
