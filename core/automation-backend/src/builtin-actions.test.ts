import { describe, expect, it } from "bun:test";
import { auditConfigBounds } from "@checkstack/backend-api";
import { aiAnalyzeAction } from "./ai-action";
import { logAction, notifyUserAction } from "./builtin-actions";
import { closeProblemConfigSchema, openProblemConfigSchema } from "./problems";

// The action registry refuses a schema that breaks this contract, and then the
// whole platform does not start (outside of production).
describe("config schemas of the built-in actions", () => {
  const schemas = {
    log: logAction.config.schema,
    notify_user: notifyUserAction.config.schema,
    ai_analyze: aiAnalyzeAction.config.schema,
    open_problem: openProblemConfigSchema,
    close_problem: closeProblemConfigSchema,
  };
  for (const [id, schema] of Object.entries(schemas)) {
    it(`${id}: every field is described and bounded`, () => {
      expect(auditConfigBounds({ schema })).toEqual([]);
    });
  }
});
