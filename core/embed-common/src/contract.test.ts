import { describe, expect, it } from "bun:test";

import { embedAccess, embedContract } from "./index";

interface ProcMeta {
  access?: unknown[];
  instanceAccess?: { by: string };
  accessNote?: { summary: string };
  ai?: unknown;
  docs?: { summary?: string };
}

function metaOf(proc: unknown): ProcMeta {
  const orpc = (proc as { "~orpc"?: { meta?: unknown } })["~orpc"];
  return (orpc?.meta ?? {}) as ProcMeta;
}

describe("embedContract", () => {
  it("gates listWidgets by the widget read rule with the type mode", () => {
    const meta = metaOf(embedContract.listWidgets);
    expect(meta.access).toEqual([embedAccess.read]);
    expect(meta.instanceAccess).toEqual({ by: "type" });
  });

  it("scopes resolveEntityLinks as a list filter on the read rule", () => {
    const meta = metaOf(embedContract.resolveEntityLinks);
    expect(meta.access).toEqual([embedAccess.read]);
    expect(meta.instanceAccess).toEqual({ by: "listFilter" });
  });

  it("enforces resolveWidgetData per system in the handler (documented by accessNote)", () => {
    const meta = metaOf(embedContract.resolveWidgetData);
    // The host entity ref is resolved to systems inside the handler, so no
    // declarative mode can name the system; the note documents the decision
    // pinned by decideWidgetDataAccess + widget-access.test.ts.
    expect(meta.access).toEqual([]);
    expect(meta.instanceAccess).toBeUndefined();
    expect(meta.accessNote?.summary).toContain("decideWidgetDataAccess");
    expect(meta.accessNote?.summary).toContain("decideInstanceWidgetAccess");
  });

  it("exposes every read procedure to agents and the API docs", () => {
    for (const proc of [
      embedContract.listWidgets,
      embedContract.resolveWidgetData,
      embedContract.resolveEntityLinks,
    ]) {
      const meta = metaOf(proc);
      expect(meta.ai).toBeDefined();
      expect(meta.docs?.summary ?? "").not.toHaveLength(0);
    }
  });
});
