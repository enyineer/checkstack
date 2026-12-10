import { describe, expect, it } from "bun:test";
import { foreignResourceType } from "./access-utils";
import {
  auditContractDocs,
  auditProcedureDocs,
  firstSentence,
  procedureEffect,
  renderDocsPlaceholders,
  resolveProcedureDocs,
  standardProcedureErrors,
  type DocumentableMeta,
} from "./procedure-docs";

const base: DocumentableMeta = {
  userType: "authenticated",
  operationType: "query",
  access: [],
};

describe("firstSentence", () => {
  it("stops at the first sentence end", () => {
    expect(firstSentence({ text: "List systems. Then do more." })).toBe(
      "List systems",
    );
  });
  it("does not split on dotted names or abbreviations", () => {
    expect(
      firstSentence({
        text: "Use catalog.listSystems (e.g. with a query) to find ids. Next.",
      }),
    ).toBe("Use catalog.listSystems (e.g. with a query) to find ids");
  });
  it("caps long sentences on a word boundary", () => {
    const long = `${"word ".repeat(80)}end.`;
    const out = firstSentence({ text: long });
    expect(out.length).toBeLessThanOrEqual(200);
    expect(out.endsWith("…")).toBe(true);
  });
  it("collapses whitespace and handles no terminator", () => {
    expect(firstSentence({ text: "a\n  b" })).toBe("a b");
  });
});

describe("renderDocsPlaceholders", () => {
  it("renders markdown and plain variants", () => {
    const text = "Use {{tool:catalog.listSystems}} first.";
    expect(renderDocsPlaceholders({ text })).toBe(
      "Use `catalog.listSystems` first.",
    );
    expect(renderDocsPlaceholders({ text, markdown: false })).toBe(
      "Use catalog.listSystems first.",
    );
  });
});

describe("procedureEffect", () => {
  it("prefers ai.effect, then derives", () => {
    expect(
      procedureEffect({
        meta: {
          operationType: "mutation",
          ai: { effect: "destructive", description: "x" },
        },
      }),
    ).toBe("destructive");
    expect(procedureEffect({ meta: { operationType: "query" } })).toBe("read");
    expect(procedureEffect({ meta: { operationType: "mutation" } })).toBe(
      "mutate",
    );
    expect(
      procedureEffect({
        meta: {
          operationType: "mutation",
          deletes: { resourceType: foreignResourceType({ qualified: "a.b" }), idParam: "id" },
        },
      }),
    ).toBe("destructive");
  });
});

describe("standardProcedureErrors", () => {
  const codes = (userType: DocumentableMeta["userType"]) =>
    standardProcedureErrors({ meta: { userType, access: [] } }).map(
      (e) => e.code,
    );
  it("varies with the user type", () => {
    expect(codes("authenticated")).toEqual([
      "BAD_REQUEST",
      "UNAUTHORIZED",
      "FORBIDDEN",
    ]);
    expect(codes("public")).toEqual(["BAD_REQUEST", "FORBIDDEN"]);
    expect(codes("anonymous")).toEqual(["BAD_REQUEST"]);
  });
});

describe("resolveProcedureDocs", () => {
  it("derives from ai.description", () => {
    const docs = resolveProcedureDocs({
      meta: {
        ...base,
        ai: {
          effect: "read",
          description:
            "List the systems. Resolve names with {{tool:catalog.getSystem}}.",
        },
      },
    });
    expect(docs.source).toBe("ai");
    expect(docs.summary).toBe("List the systems");
    expect(docs.description).toContain("`catalog.getSystem`");
    expect(docs.sideEffects).toEqual(["None. Read-only: nothing is changed."]);
    expect(docs.idempotent).toBe(true);
  });
  it("prefers authored docs and keeps authored errors first", () => {
    const docs = resolveProcedureDocs({
      meta: {
        ...base,
        operationType: "mutation",
        docs: {
          summary: "Create a thing",
          sideEffects: ["Sends a notification to subscribers."],
          idempotent: false,
          errors: [{ code: "CONFLICT", when: "The name is taken." }],
        },
        ai: { effect: "mutate", description: "ignored for the summary" },
      },
    });
    expect(docs.source).toBe("docs");
    expect(docs.summary).toBe("Create a thing");
    expect(docs.sideEffects).toEqual(["Sends a notification to subscribers."]);
    expect(docs.idempotent).toBe(false);
    expect(docs.errors[0]?.code).toBe("CONFLICT");
    expect(docs.errors.map((e) => e.code)).toContain("FORBIDDEN");
  });
  it("reports deletes as a side effect and leaves idempotency unset", () => {
    const docs = resolveProcedureDocs({
      meta: {
        ...base,
        operationType: "mutation",
        deletes: { resourceType: foreignResourceType({ qualified: "a.b" }), idParam: "id" },
        docs: { summary: "Delete a thing" },
      },
    });
    expect(docs.effect).toBe("destructive");
    expect(docs.sideEffects[0]).toContain("team grants");
    expect(docs.idempotent).toBeUndefined();
  });
  it("reports source none without any text", () => {
    expect(resolveProcedureDocs({ meta: base }).source).toBe("none");
  });
});

describe("auditProcedureDocs", () => {
  it("accepts an ai.description-only procedure", () => {
    expect(
      auditProcedureDocs({
        meta: { ...base, ai: { effect: "read", description: "Does a thing." } },
      }),
    ).toEqual([]);
  });
  it("flags a procedure with no summary", () => {
    expect(auditProcedureDocs({ meta: base })[0]).toContain("no summary");
    expect(
      auditProcedureDocs({ meta: { ...base, ai: { exclude: "internal" } } })[0],
    ).toContain("no summary");
  });
  it("accepts docs.summary on an excluded procedure", () => {
    expect(
      auditProcedureDocs({
        meta: { ...base, ai: { exclude: "x" }, docs: { summary: "Does it" } },
      }),
    ).toEqual([]);
  });
  it("rejects malformed docs", () => {
    const problems = auditProcedureDocs({
      meta: {
        ...base,
        docs: {
          summary: "x".repeat(201),
          sideEffects: [],
          errors: [{ code: "lowercase", when: "" }],
        },
      },
    });
    expect(problems.join("|")).toContain("under 200");
    expect(problems.join("|")).toContain("sideEffects");
    expect(problems.join("|")).toContain("errors");
  });
  it("rejects placeholders in the summary and em dashes", () => {
    expect(
      auditProcedureDocs({
        meta: { ...base, docs: { summary: "Use {{tool:a.b}}" } },
      })[0],
    ).toContain("plain text");
    expect(
      auditProcedureDocs({
        meta: { ...base, docs: { summary: "A — B" } },
      })[0],
    ).toContain("em dash");
  });
});

describe("auditContractDocs", () => {
  it("returns one gap per undocumented procedure", () => {
    const gaps = auditContractDocs({
      procedures: new Map([
        ["ok", { ...base, docs: { summary: "Fine" } }],
        ["bad", base],
      ]),
    });
    expect(gaps.map((g) => g.procedure)).toEqual(["bad"]);
  });
});
