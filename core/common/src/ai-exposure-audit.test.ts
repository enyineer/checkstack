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

  it("requires a non-empty exclude reason and a handTool ref", () => {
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
        meta: { userType: "user", ai: { handTool: {} as never } },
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
        [
          "a",
          {
            userType: "user",
            operationType: "query",
            ai: { effect: "read", description: "" },
          },
        ],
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
