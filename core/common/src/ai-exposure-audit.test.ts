import { describe, expect, it } from "bun:test";
import {
  auditContractAiExposure,
  auditProcedureAiExposure,
} from "./ai-exposure-audit";

describe("auditProcedureAiExposure", () => {
  it("ignores service and anonymous procedures", () => {
    expect(auditProcedureAiExposure({ meta: { userType: "service" } })).toEqual(
      [],
    );
    expect(
      auditProcedureAiExposure({ meta: { userType: "anonymous" } }),
    ).toEqual([]);
  });

  it("flags missing ai on exposed user types", () => {
    for (const userType of ["public", "authenticated", "user"] as const) {
      expect(auditProcedureAiExposure({ meta: { userType } })).toHaveLength(1);
    }
  });

  it("accepts a valid exposure", () => {
    expect(
      auditProcedureAiExposure({
        meta: {
          userType: "user",
          ai: {
            effect: "read",
            description: "Lists things.",
            transports: ["chat", "mcp"],
          },
        },
      }),
    ).toEqual([]);
  });

  it("flags empty description and bad effect", () => {
    const problems = auditProcedureAiExposure({
      meta: {
        userType: "user",
        ai: { effect: "write", description: " " } as never,
      },
    });
    expect(problems).toHaveLength(2);
  });

  it("requires a non-empty exclude reason and coveredBy", () => {
    expect(
      auditProcedureAiExposure({
        meta: { userType: "user", ai: { exclude: "" } },
      }),
    ).toHaveLength(1);
    expect(
      auditProcedureAiExposure({
        meta: { userType: "user", ai: { exclude: "Returns a signing key." } },
      }),
    ).toEqual([]);
    expect(
      auditProcedureAiExposure({
        meta: { userType: "user", ai: { coveredBy: "" } },
      }),
    ).toHaveLength(1);
  });

  it("flags invalid transports", () => {
    expect(
      auditProcedureAiExposure({
        meta: {
          userType: "user",
          ai: { effect: "read", description: "x", transports: [] },
        },
      }),
    ).toHaveLength(1);
  });
});

describe("auditContractAiExposure", () => {
  it("reports one gap per offending procedure", () => {
    const gaps = auditContractAiExposure({
      procedures: new Map([
        ["a", { userType: "user", operationType: "query" }],
        [
          "b",
          {
            userType: "user",
            operationType: "query",
            ai: { effect: "read", description: "ok" },
          },
        ],
        ["c", { userType: "service", operationType: "query" }],
      ]),
    });
    expect(gaps.map((g) => g.procedure)).toEqual(["a"]);
  });

  it("flags a mutate effect on a query procedure", () => {
    const gaps = auditContractAiExposure({
      procedures: new Map([
        [
          "a",
          {
            userType: "user",
            operationType: "query",
            ai: { effect: "mutate", description: "ok" },
          },
        ],
      ]),
    });
    expect(gaps).toHaveLength(1);
  });
});
